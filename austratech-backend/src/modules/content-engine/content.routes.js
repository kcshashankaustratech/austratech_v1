import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireContentAction } from '../../middlewares/authorize.js';
import { resolveContentType } from '../../middlewares/resolveContentType.js';
import { validate } from '../../middlewares/validate.js';
import * as c from './content.controller.js';
import * as v from './content.validation.js';

/**
 * Mounted at /admin/content. Order on every route: authenticate -> permission for the action ->
 * resolve the type (404 if unknown/disabled) -> validate input -> controller.
 * Permission comes first so a caller without access cannot learn which types exist.
 */
const guard = (action) => [requireContentAction(action), resolveContentType()];
const r = Router();
r.use(authenticate);

r.get('/:type', ...guard('view'), validate({ params: v.typeParams, query: v.listQuery }), c.list);
r.post('/:type', ...guard('create'), validate({ params: v.typeParams, body: v.createBody }), c.create);

r.get('/:type/:id', ...guard('view'), validate({ params: v.entryParams }), c.get);
r.patch('/:type/:id', ...guard('edit'), validate({ params: v.entryParams, body: v.updateBody }), c.update);
r.delete('/:type/:id', ...guard('delete'), validate({ params: v.entryParams }), c.remove);
r.post('/:type/:id/duplicate', ...guard('create'), validate({ params: v.entryParams }), c.duplicate);

// Workflow
r.post('/:type/:id/submit', ...guard('edit'), validate({ params: v.entryParams, body: v.reviewedBody }), c.submit);
r.post('/:type/:id/approve', ...guard('approve'), validate({ params: v.entryParams, body: v.reviewedBody }), c.approve);
r.post('/:type/:id/reject', ...guard('approve'), validate({ params: v.entryParams, body: v.optionalVersionBody }), c.reject);
r.post('/:type/:id/publish', ...guard('publish'), validate({ params: v.entryParams, body: v.publishBody }), c.publish);
r.post('/:type/:id/published-at', ...guard('publish'), validate({ params: v.entryParams, body: v.publishedAtBody }), c.setPublishedAt);
r.post('/:type/:id/unpublish', ...guard('publish'), validate({ params: v.entryParams, body: v.optionalVersionBody }), c.unpublish);
r.post('/:type/:id/archive', ...guard('edit'), validate({ params: v.entryParams, body: v.optionalVersionBody }), c.archive);

// Preview + history
r.post('/:type/:id/preview', ...guard('view'), validate({ params: v.entryParams }), c.createPreview);
r.get('/:type/:id/revisions', ...guard('view'), validate({ params: v.entryParams, query: v.revisionListQuery }), c.revisions);
r.get('/:type/:id/revisions/:version', ...guard('view'), validate({ params: v.revisionParams }), c.revision);
r.get('/:type/:id/revisions/:version/diff', ...guard('view'), validate({ params: v.revisionParams, query: v.diffQuery }), c.diff);
r.post('/:type/:id/revisions/:version/restore', ...guard('edit'), validate({ params: v.revisionParams, body: v.restoreBody }), c.restore);

export default r;

/** GET /preview?token=... (or X-Preview-Token header). Mounted separately: authenticated by the token itself. */
export const previewRouter = Router();
previewRouter.get('/', validate({ query: v.previewQuery }), c.readPreviewToken);
