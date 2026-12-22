import ms from 'ms';
import { config } from '../../config/index.js';
import { asyncHandler } from '../../core/asyncHandler.js';
import { noContent, ok } from '../../core/response.js';
import { AppError } from '../../core/AppError.js';
import { ctxFrom } from '../audit/audit.service.js';
import * as service from './auth.service.js';
import * as mfa from './mfa.service.js';

export const REFRESH_COOKIE = 'at_refresh';
const cookieOpts = () => ({
  httpOnly: true,
  secure: config.cookie.secure,
  sameSite: config.cookie.sameSite,
  domain: config.cookie.domain,
  path: `${config.apiPrefix}/auth`, // only sent to auth endpoints
});
const setRefreshCookie = (res, token) => res.cookie(REFRESH_COOKIE, token, { ...cookieOpts(), maxAge: ms(config.jwt.refreshTtl) });
const clearRefreshCookie = (res) => res.clearCookie(REFRESH_COOKIE, cookieOpts());

/** Sends a session result: refresh token goes in an httpOnly cookie, never in the body. */
function sendSession(res, session, extra = {}) {
  setRefreshCookie(res, session.refreshToken);
  return ok(res, { accessToken: session.accessToken, expiresIn: session.expiresIn, user: session.user, ...extra });
}

export const login = asyncHandler(async (req, res) => {
  const result = await service.login(req.body, ctxFrom(req));
  if (result.status === 'authenticated') return sendSession(res, result);
  return ok(res, { status: result.status, mfaToken: result.mfaToken });
});

export const mfaVerify = asyncHandler(async (req, res) => {
  sendSession(res, await service.verifyMfaLogin(req.body, ctxFrom(req)));
});

export const mfaEnrollStart = asyncHandler(async (req, res) => {
  ok(res, await service.startEnrollmentWithToken(req.body.mfaToken));
});

export const mfaEnrollFinish = asyncHandler(async (req, res) => {
  const session = await service.finishEnrollmentWithToken(req.body, ctxFrom(req));
  sendSession(res, session, { recoveryCodes: session.recoveryCodes });
});

// Voluntary enrolment for already signed-in users
export const mfaSetup = asyncHandler(async (req, res) => ok(res, await mfa.startEnrollment(req.user)));
export const mfaEnable = asyncHandler(async (req, res) =>
  ok(res, { recoveryCodes: await service.finishEnrollmentAuthenticated(req.user, req.body.code, ctxFrom(req)) }),
);

export const refresh = asyncHandler(async (req, res) => {
  const raw = req.cookies?.[REFRESH_COOKIE];
  if (!raw) throw AppError.unauthorized('No session');
  try {
    sendSession(res, await service.refresh(raw, ctxFrom(req)));
  } catch (err) {
    clearRefreshCookie(res);
    throw err;
  }
});

export const logout = asyncHandler(async (req, res) => {
  await service.logout(req.cookies?.[REFRESH_COOKIE], ctxFrom(req));
  clearRefreshCookie(res);
  noContent(res);
});

export const forgotPassword = asyncHandler(async (req, res) => {
  await service.forgotPassword(req.body, ctxFrom(req));
  ok(res, { message: 'If an account exists for that email, a reset link has been sent.' });
});

export const resetPassword = asyncHandler(async (req, res) => {
  await service.resetPassword(req.body, ctxFrom(req));
  ok(res, { message: 'Password updated. Please sign in.' });
});

export const changePassword = asyncHandler(async (req, res) => {
  await service.changePassword(req.user, req.body, ctxFrom(req));
  clearRefreshCookie(res);
  ok(res, { message: 'Password changed. Please sign in again.' });
});
