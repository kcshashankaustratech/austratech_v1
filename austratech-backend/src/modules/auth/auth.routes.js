import { Router } from 'express';
import { authLimiter } from '../../middlewares/rateLimiter.js';
import { validate } from '../../middlewares/validate.js';
import { authenticate } from '../../middlewares/authenticate.js';
import { trustedOrigin } from '../../middlewares/trustedOrigin.js';
import * as c from './auth.controller.js';
import * as v from './auth.validation.js';

const r = Router();

r.post('/login', authLimiter, validate({ body: v.loginBody }), c.login);
r.post('/mfa/verify', authLimiter, validate({ body: v.mfaVerifyBody }), c.mfaVerify);
r.post('/mfa/enroll/start', authLimiter, validate({ body: v.mfaEnrollStartBody }), c.mfaEnrollStart);
r.post('/mfa/enroll/finish', authLimiter, validate({ body: v.mfaEnrollFinishBody }), c.mfaEnrollFinish);
r.post('/refresh', trustedOrigin, c.refresh);
r.post('/logout', trustedOrigin, c.logout);
r.post('/forgot-password', authLimiter, validate({ body: v.forgotBody }), c.forgotPassword);
r.post('/reset-password', authLimiter, validate({ body: v.resetBody }), c.resetPassword);

// Signed-in users
r.post('/change-password', authenticate, validate({ body: v.changePasswordBody }), c.changePassword);
r.post('/mfa/setup', authenticate, c.mfaSetup);
r.post('/mfa/enable', authenticate, validate({ body: v.mfaEnableBody }), c.mfaEnable);

export default r;
