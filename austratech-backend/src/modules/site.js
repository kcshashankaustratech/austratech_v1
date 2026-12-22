// Shared by the Step 5 site modules.
import { authenticate } from '../middlewares/authenticate.js';
import { requireSystem } from '../middlewares/authorize.js';
import { refreshSite } from './content-engine/revalidate.js';
import * as audit from './audit/audit.service.js';

export const guard = (permission) => [authenticate, requireSystem(permission)];
const TAGS = { menu: 'menus', settings: 'settings', term: 'taxonomy', redirect: 'redirects', media: 'media' };
export const log = (req, action, targetType, targetId, metadata) => {
  if (TAGS[targetType]) void refreshSite(TAGS[targetType]);
  return audit.record({ actor: req.user, action, targetType, targetId, metadata, ctx: audit.ctxFrom(req) });
};
