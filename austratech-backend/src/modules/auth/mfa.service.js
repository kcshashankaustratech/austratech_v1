import { authenticator } from 'otplib';
import { config } from '../../config/index.js';
import { AppError } from '../../core/AppError.js';
import { decrypt, encrypt, randomToken, sha256 } from '../../utils/crypto.js';
import { User } from '../users/user.model.js';

authenticator.options = { window: 1, step: 30, digits: 6 };

const SECRET_SELECT = '+mfa.secretEnc +mfa.pendingSecretEnc +mfa.recoveryCodeHashes';
export const loadWithMfa = (id) => User.findById(id).select(SECRET_SELECT).populate('roles');

const newRecoveryCodes = () => Array.from({ length: 8 }, () => randomToken(6).toUpperCase());

/** Step 1 of enrolment: create a pending secret. The user must prove a code before it is enabled. */
export async function startEnrollment(user) {
  if (user.mfa?.enabled) throw AppError.conflict('MFA is already enabled');
  const secret = authenticator.generateSecret();
  await User.updateOne({ _id: user._id }, { $set: { 'mfa.pendingSecretEnc': encrypt(secret) } });
  return { secret, otpauthUrl: authenticator.keyuri(user.email, config.mfa.issuer, secret) };
}

/** Step 2: verify first code, enable MFA, return one-time recovery codes (shown once, stored hashed). */
export async function finishEnrollment(userId, code) {
  const user = await loadWithMfa(userId);
  if (!user.mfa?.pendingSecretEnc) throw AppError.badRequest('Start MFA enrolment first');
  const secret = decrypt(user.mfa.pendingSecretEnc);
  if (!authenticator.check(code, secret)) throw AppError.badRequest('Invalid authentication code');

  const codes = newRecoveryCodes();
  await User.updateOne(
    { _id: user._id },
    {
      $set: {
        'mfa.enabled': true,
        'mfa.secretEnc': user.mfa.pendingSecretEnc,
        'mfa.recoveryCodeHashes': codes.map(sha256),
        'mfa.lastUsedStep': Math.floor(Date.now() / 30000),
      },
      $unset: { 'mfa.pendingSecretEnc': '' },
    },
  );
  return codes;
}

/** Verifies a TOTP code (with replay protection) or a single-use recovery code. */
export async function verifySecondFactor(user, { code, recoveryCode }) {
  if (recoveryCode) {
    const hash = sha256(recoveryCode.trim().toUpperCase());
    const res = await User.updateOne({ _id: user._id, 'mfa.recoveryCodeHashes': hash }, { $pull: { 'mfa.recoveryCodeHashes': hash } });
    return res.modifiedCount === 1;
  }
  if (!user.mfa?.secretEnc) return false;
  const delta = authenticator.checkDelta(code, decrypt(user.mfa.secretEnc));
  if (delta === null) return false;
  const step = Math.floor(Date.now() / 30000) + delta;
  // Atomic: only accept a step newer than the last one used
  const res = await User.updateOne({ _id: user._id, 'mfa.lastUsedStep': { $lt: step } }, { $set: { 'mfa.lastUsedStep': step } });
  return res.modifiedCount === 1;
}

export const resetMfa = (userId) =>
  User.updateOne(
    { _id: userId },
    { $set: { 'mfa.enabled': false, 'mfa.lastUsedStep': 0 }, $unset: { 'mfa.secretEnc': '', 'mfa.pendingSecretEnc': '', 'mfa.recoveryCodeHashes': '' } },
  );
