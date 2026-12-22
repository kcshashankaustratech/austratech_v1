import { rateLimit } from 'express-rate-limit';
import { config } from '../config/index.js';

/** The Next.js server renders many pages from one IP, so its reads (with the shared secret) are not limited. */
const fromSite = (req) => req.method === 'GET' && !!config.revalidate.secret && req.path.startsWith(`${config.apiPrefix}/public/`) && req.get('x-site-key') === config.revalidate.secret;

const build = (max, windowMs = config.rateLimit.windowMs) =>
  rateLimit({
    windowMs,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: (req) => config.isTest || fromSite(req),
    handler: (req, res) =>
      res.status(429).json({
        error: { code: 'RATE_LIMITED', message: 'Too many requests, please try again later', requestId: req.id },
      }),
  });

export const globalLimiter = build(config.rateLimit.max);
/** Login, refresh, forgot-password */
export const authLimiter = build(config.rateLimit.authMax);
/** Public enquiry form: 5 per hour per IP */
export const publicFormLimiter = build(5, 60 * 60 * 1000);
/** Public comment form: its own counter, same 5 per hour per IP */
export const commentFormLimiter = build(5, 60 * 60 * 1000);
