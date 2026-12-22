import { asyncHandler } from '../core/asyncHandler.js';
import { getType } from '../modules/content-types/registry.service.js';

/**
 * Loads the registered content type named by req.params.type into req.contentType
 * ({ key, version, definition, ... }). 404 when it does not exist or is disabled/retired.
 *
 * Order on content routes (Step 4):  authenticate -> requireContentAction(action) -> resolveContentType
 * Permission is checked first so users without access cannot probe which types exist.
 */
export const resolveContentType = ({ allowInactive = false } = {}) =>
  asyncHandler(async (req, _res, next) => {
    req.contentType = await getType(req.params.type, { allowInactive });
    next();
  });
