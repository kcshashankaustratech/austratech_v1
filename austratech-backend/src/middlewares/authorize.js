import { AppError } from '../core/AppError.js';
import { CONTENT_ACTIONS } from '../modules/roles/permissions.js';

/** Requires a system permission, e.g. requireSystem('users.manage'). Use after authenticate. */
export const requireSystem = (permission) => (req, _res, next) =>
  req.access?.hasSystem(permission) ? next() : next(AppError.forbidden());

/** Only the Super Admin role passes. A custom role with users.manage is not enough. Use after authenticate. */
export const requireSuperAdmin = (req, _res, next) => (req.access?.superAdmin ? next() : next(AppError.forbidden()));

/**
 * Requires a content action on the content type named in req.params.type.
 * Sets req.contentAccess = { ownOnly } for the content engine (Step 4) to apply in its queries.
 */
export const requireContentAction = (action) => {
  if (!CONTENT_ACTIONS.includes(action)) throw new Error(`Unknown content action: ${action}`);
  return (req, _res, next) => {
    const { allowed, ownOnly } = req.access.content(req.params.type, action);
    if (!allowed) return next(AppError.forbidden());
    req.contentAccess = { ownOnly };
    next();
  };
};
