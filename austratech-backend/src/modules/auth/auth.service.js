import { config } from '../../config/index.js';
import { AppError } from '../../core/AppError.js';
import { randomToken, sha256 } from '../../utils/crypto.js';
import { sendMail } from '../../utils/mailer.js';
import * as audit from '../audit/audit.service.js';
import { AUDIT } from '../audit/audit.actions.js';
import { AccessContext } from '../roles/permissions.js';
import { User } from '../users/user.model.js';
import { PasswordToken } from './passwordToken.model.js';
import { burnPasswordCheck, hashPassword, verifyPassword } from './password.js';
import * as mfa from './mfa.service.js';
import * as tokens from './token.service.js';
import { toPublicUser } from './auth.serializer.js';

const INVALID = () => new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');

async function issueSession(user, ctx, family) {
  const refresh = await tokens.createRefreshToken(user, ctx, family);
  return {
    status: 'authenticated',
    user: toPublicUser(user),
    accessToken: tokens.signAccessToken(user),
    expiresIn: tokens.accessTtlSeconds(),
    refreshToken: refresh.token,
    refreshExpiresAt: refresh.expiresAt,
  };
}

async function completeLogin(user, ctx) {
  await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date(), failedLoginCount: 0 }, $unset: { lockUntil: '' } });
  await audit.record({ actor: user, action: AUDIT.LOGIN_SUCCESS, targetType: 'user', targetId: user._id, ctx });
  return issueSession(user, ctx);
}

/** Counts a failed attempt and locks the account after too many. */
async function registerFailure(user, action, ctx) {
  await User.updateOne({ _id: user._id }, { $inc: { failedLoginCount: 1 } }); // atomic increment
  const { failedLoginCount } = await User.findById(user._id).select('failedLoginCount').lean();
  let locked = false;
  if (failedLoginCount >= config.lockout.maxAttempts) {
    await User.updateOne({ _id: user._id }, { $set: { lockUntil: new Date(Date.now() + config.lockout.minutes * 60000), failedLoginCount: 0 } });
    locked = true;
  }
  await audit.record({ actor: user, action: locked ? AUDIT.LOGIN_LOCKED : action, outcome: 'failure', targetType: 'user', targetId: user._id, ctx });
}

export async function login({ email, password }, ctx) {
  const user = await User.findOne({ email }).select('+passwordHash +mfa.secretEnc').populate('roles');
  if (!user) {
    await burnPasswordCheck(password);
    await audit.record({ action: AUDIT.LOGIN_FAILED, outcome: 'failure', metadata: { email }, ctx });
    throw INVALID();
  }
  // Locked accounts get the same generic error so the lock state can't be probed.
  if (user.isLocked()) {
    await audit.record({ actor: user, action: AUDIT.LOGIN_FAILED, outcome: 'failure', metadata: { reason: 'locked' }, ctx });
    throw INVALID();
  }
  if (!(await verifyPassword(user.passwordHash, password))) {
    await registerFailure(user, AUDIT.LOGIN_FAILED, ctx);
    throw INVALID();
  }
  if (user.status !== 'active') throw new AppError(403, 'ACCOUNT_DEACTIVATED', 'This account has been deactivated');

  const access = new AccessContext(user.roles);
  if (user.mfa?.enabled) return { status: 'mfa_required', mfaToken: tokens.signMfaToken(user, 'mfa_challenge') };
  if (access.mfaRequired) return { status: 'mfa_enrollment_required', mfaToken: tokens.signMfaToken(user, 'mfa_enroll') };
  return completeLogin(user, ctx);
}

export async function verifyMfaLogin({ mfaToken, code, recoveryCode }, ctx) {
  const payload = tokens.verifyMfaToken(mfaToken, 'mfa_challenge');
  const user = await mfa.loadWithMfa(payload.sub);
  if (!user || user.status !== 'active' || user.tokenVersion !== payload.ver || user.isLocked()) throw INVALID();

  if (!(await mfa.verifySecondFactor(user, { code, recoveryCode }))) {
    await registerFailure(user, AUDIT.MFA_FAILED, ctx);
    throw new AppError(401, 'INVALID_MFA_CODE', 'Invalid authentication code');
  }
  return completeLogin(user, ctx);
}

/** Forced enrolment for roles that require MFA (uses the enrol token from login). */
async function userFromEnrollToken(mfaToken) {
  const payload = tokens.verifyMfaToken(mfaToken, 'mfa_enroll');
  const user = await User.findById(payload.sub).populate('roles');
  if (!user || user.status !== 'active' || user.tokenVersion !== payload.ver) throw AppError.unauthorized();
  return user;
}

export async function startEnrollmentWithToken(mfaToken) {
  return mfa.startEnrollment(await userFromEnrollToken(mfaToken));
}

export async function finishEnrollmentWithToken({ mfaToken, code }, ctx) {
  const user = await userFromEnrollToken(mfaToken);
  const recoveryCodes = await mfa.finishEnrollment(user._id, code);
  await audit.record({ actor: user, action: AUDIT.MFA_ENABLED, targetType: 'user', targetId: user._id, ctx });
  const session = await completeLogin(user, ctx);
  return { ...session, recoveryCodes };
}

export async function finishEnrollmentAuthenticated(user, code, ctx) {
  const recoveryCodes = await mfa.finishEnrollment(user._id, code);
  await audit.record({ actor: user, action: AUDIT.MFA_ENABLED, targetType: 'user', targetId: user._id, ctx });
  return recoveryCodes;
}

export async function refresh(rawToken, ctx) {
  const res = await tokens.consumeRefreshToken(rawToken);
  if (!res.ok) {
    if (res.reuse) await audit.record({ action: AUDIT.REFRESH_REUSE, outcome: 'failure', targetType: 'user', targetId: res.userId, ctx });
    throw AppError.unauthorized('Session expired. Please sign in again.');
  }
  const user = await User.findById(res.userId).populate('roles');
  if (!user || user.status !== 'active') throw AppError.unauthorized('Session expired. Please sign in again.');
  return issueSession(user, ctx, res.family);
}

export async function logout(rawToken, ctx) {
  if (!rawToken) return;
  const userId = await tokens.revokeFamilyByToken(rawToken);
  if (userId) await audit.record({ action: AUDIT.LOGOUT, targetType: 'user', targetId: userId, ctx });
}

async function createPasswordToken(user, purpose, ttlMinutes) {
  await PasswordToken.deleteMany({ user: user._id, purpose, usedAt: null });
  const raw = randomToken(32);
  await PasswordToken.create({ user: user._id, tokenHash: sha256(raw), purpose, expiresAt: new Date(Date.now() + ttlMinutes * 60000) });
  return raw;
}

/** Always resolves the same way so callers cannot learn which emails exist. */
export async function forgotPassword({ email }, ctx) {
  const user = await User.findOne({ email, status: 'active' });
  if (!user) return;
  const raw = await createPasswordToken(user, 'reset', 60);
  await audit.record({ actor: user, action: AUDIT.PASSWORD_RESET_REQUESTED, targetType: 'user', targetId: user._id, ctx });
  await sendMail({
    to: user.email,
    subject: 'Reset your Austratech CMS password',
    text: `Use this link to choose a new password (valid for 60 minutes):\n${config.adminAppUrl}/reset-password?token=${raw}\n\nIf you did not request this, ignore this email.`,
  });
}

export async function setPassword(user, newPassword) {
  const passwordHash = await hashPassword(newPassword);
  await User.updateOne(
    { _id: user._id },
    { $set: { passwordHash, passwordChangedAt: new Date(), failedLoginCount: 0 }, $unset: { lockUntil: '' }, $inc: { tokenVersion: 1 } },
  );
  await PasswordToken.deleteMany({ user: user._id, usedAt: null }); // old reset links stop working
  await tokens.revokeAllForUser(user._id); // sign out everywhere
}

export async function resetPassword({ token, password }, ctx) {
  const record = await PasswordToken.findOneAndUpdate(
    { tokenHash: sha256(token), usedAt: null, expiresAt: { $gt: new Date() } },
    { $set: { usedAt: new Date() } },
  );
  if (!record) throw AppError.badRequest('This link is invalid or has expired');
  const user = await User.findById(record.user);
  if (!user || user.status !== 'active') throw AppError.badRequest('This link is invalid or has expired');
  if (password.toLowerCase() === user.email) throw AppError.validation('Password must not be your email address');
  await setPassword(user, password);
  await audit.record({ actor: user, action: AUDIT.PASSWORD_RESET, targetType: 'user', targetId: user._id, metadata: { purpose: record.purpose }, ctx });
}

export async function changePassword(user, { currentPassword, newPassword }, ctx) {
  const full = await User.findById(user._id).select('+passwordHash');
  if (!(await verifyPassword(full.passwordHash, currentPassword))) throw new AppError(400, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect');
  if (newPassword.toLowerCase() === user.email) throw AppError.validation('Password must not be your email address');
  await setPassword(user, newPassword);
  await audit.record({ actor: user, action: AUDIT.PASSWORD_CHANGED, targetType: 'user', targetId: user._id, ctx });
}

