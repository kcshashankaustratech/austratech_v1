import jwt from 'jsonwebtoken';
import ms from 'ms';
import { config } from '../../config/index.js';
import { AppError } from '../../core/AppError.js';
import { randomToken, sha256 } from '../../utils/crypto.js';
import { RefreshToken } from './refreshToken.model.js';

const ALG = { algorithms: ['HS256'] };

export const accessTtlSeconds = () => Math.floor(ms(config.jwt.accessTtl) / 1000);
export const refreshTtlMs = () => ms(config.jwt.refreshTtl);

export function signAccessToken(user) {
  return jwt.sign({ typ: 'access', ver: user.tokenVersion }, config.jwt.accessSecret, {
    subject: String(user._id),
    expiresIn: config.jwt.accessTtl,
    algorithm: 'HS256',
  });
}

export function verifyAccessToken(token) {
  const payload = jwt.verify(token, config.jwt.accessSecret, ALG);
  if (payload.typ !== 'access') throw new Error('wrong token type');
  return payload;
}

/** Short-lived token proving the password step passed; usable only for MFA endpoints. */
export function signMfaToken(user, purpose /* 'mfa_challenge' | 'mfa_enroll' */) {
  return jwt.sign({ typ: purpose, ver: user.tokenVersion }, config.jwt.refreshSecret, {
    subject: String(user._id),
    expiresIn: '10m',
    algorithm: 'HS256',
  });
}

export function verifyMfaToken(token, purpose) {
  try {
    const payload = jwt.verify(token, config.jwt.refreshSecret, ALG);
    if (payload.typ !== purpose) throw new Error('wrong token type');
    return payload;
  } catch {
    throw AppError.unauthorized('Invalid or expired MFA token. Please sign in again.');
  }
}

export async function createRefreshToken(user, ctx, family = randomToken(16)) {
  const token = randomToken(48);
  const expiresAt = new Date(Date.now() + refreshTtlMs());
  await RefreshToken.create({
    user: user._id,
    family,
    tokenHash: sha256(token),
    expiresAt,
    userAgent: ctx.userAgent,
    ip: ctx.ip,
  });
  return { token, expiresAt, family };
}

/**
 * Atomically consumes a refresh token. Returns { userId, family } or reports reuse.
 * Presenting an already-rotated token means it was likely stolen: the whole family is revoked.
 */
export async function consumeRefreshToken(raw) {
  const hash = sha256(raw);
  const now = new Date();
  const consumed = await RefreshToken.findOneAndUpdate(
    { tokenHash: hash, revokedAt: null, expiresAt: { $gt: now } },
    { $set: { revokedAt: now } },
  );
  if (consumed) return { ok: true, userId: consumed.user, family: consumed.family };

  const existing = await RefreshToken.findOne({ tokenHash: hash });
  if (existing?.revokedAt) {
    await RefreshToken.updateMany({ family: existing.family, revokedAt: null }, { $set: { revokedAt: now } });
    return { ok: false, reuse: true, userId: existing.user };
  }
  return { ok: false, reuse: false };
}

export async function revokeFamilyByToken(raw) {
  const existing = await RefreshToken.findOne({ tokenHash: sha256(raw) });
  if (!existing) return null;
  await RefreshToken.updateMany({ family: existing.family, revokedAt: null }, { $set: { revokedAt: new Date() } });
  return existing.user;
}

export const revokeAllForUser = (userId) =>
  RefreshToken.updateMany({ user: userId, revokedAt: null }, { $set: { revokedAt: new Date() } });
