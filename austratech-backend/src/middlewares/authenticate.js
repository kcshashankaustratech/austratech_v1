import mongoose from 'mongoose';
import { asyncHandler } from '../core/asyncHandler.js';
import { AppError } from '../core/AppError.js';
import { verifyAccessToken } from '../modules/auth/token.service.js';
import { AccessContext } from '../modules/roles/permissions.js';
import { User } from '../modules/users/user.model.js';

/**
 * Requires a valid access token. The user and roles are reloaded from the database on every
 * request, so deactivation, role changes and password resets take effect immediately.
 * Sets req.user and req.access (AccessContext).
 */
export const authenticate = asyncHandler(async (req, _res, next) => {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) throw AppError.unauthorized();

  let payload;
  try {
    payload = verifyAccessToken(header.slice(7));
  } catch {
    throw AppError.unauthorized('Invalid or expired token');
  }
  if (!mongoose.isValidObjectId(payload.sub)) throw AppError.unauthorized('Invalid or expired token');

  const user = await User.findById(payload.sub).populate('roles');
  if (!user || user.status !== 'active' || user.tokenVersion !== payload.ver) {
    throw AppError.unauthorized('Invalid or expired token');
  }
  req.user = user;
  req.access = new AccessContext(user.roles);
  next();
});
