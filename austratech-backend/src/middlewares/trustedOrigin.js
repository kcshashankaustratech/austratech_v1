import { AppError } from '../core/AppError.js';
import { config } from '../config/index.js';

/**
 * CSRF defence for cookie-authenticated endpoints (refresh, logout): browsers always send
 * Origin on cross-site POSTs, so any Origin that is not whitelisted is refused.
 */
export const trustedOrigin = (req, _res, next) => {
  const origin = req.get('origin');
  if (origin && !config.cors.origins.includes(origin)) return next(AppError.forbidden('Untrusted origin'));
  next();
};
