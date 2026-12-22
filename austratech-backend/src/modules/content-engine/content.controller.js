import { asyncHandler } from '../../core/asyncHandler.js';
import { created, noContent, ok, pageMeta } from '../../core/response.js';
import { ctxFrom } from '../audit/audit.service.js';
import * as service from './content.service.js';
import { readPreview } from './preview.service.js';
import { AppError } from '../../core/AppError.js';

/** req.contentType is set by resolveContentType, req.contentAccess by requireContentAction. */
const ctx = (req) => ({ user: req.user, access: req.access, ownOnly: !!req.contentAccess?.ownOnly, audit: ctxFrom(req) });

export const list = asyncHandler(async (req, res) => {
  const { items, ...m } = await service.list(req.contentType, req.query, ctx(req));
  ok(res, items, pageMeta(m));
});
export const get = asyncHandler(async (req, res) => ok(res, await service.get(req.contentType, req.params.id, ctx(req))));
export const create = asyncHandler(async (req, res) => created(res, await service.create(req.contentType, req.body, ctx(req))));
export const update = asyncHandler(async (req, res) => ok(res, await service.update(req.contentType, req.params.id, req.body, ctx(req))));
export const duplicate = asyncHandler(async (req, res) => created(res, await service.duplicate(req.contentType, req.params.id, ctx(req))));
export const remove = asyncHandler(async (req, res) => { await service.remove(req.contentType, req.params.id, ctx(req)); noContent(res); });

const act = (action) =>
  asyncHandler(async (req, res) => ok(res, await service.transition(req.contentType, req.params.id, action, req.body ?? {}, ctx(req))));
export const submit = act('submit');
export const approve = act('approve');
export const reject = act('reject');
export const publish = act('publish');
export const unpublish = act('unpublish');
export const archive = act('archive');

export const setPublishedAt = asyncHandler(async (req, res) => ok(res, await service.setPublishedAt(req.contentType, req.params.id, req.body, ctx(req))));

export const revisions = asyncHandler(async (req, res) => {
  const { items, ...m } = await service.listRevisions(req.contentType, req.params.id, req.query, ctx(req));
  ok(res, items, pageMeta(m));
});
export const revision = asyncHandler(async (req, res) => ok(res, await service.getRevision(req.contentType, req.params.id, req.params.version, ctx(req))));
export const diff = asyncHandler(async (req, res) => ok(res, await service.diffRevision(req.contentType, req.params.id, req.params.version, req.query.against, ctx(req))));
export const restore = asyncHandler(async (req, res) => {
  const { entry, warnings } = await service.restoreRevision(req.contentType, req.params.id, req.params.version, req.body ?? {}, ctx(req));
  ok(res, entry, warnings.length ? { warnings } : undefined);
});
export const createPreview = asyncHandler(async (req, res) => ok(res, await service.createPreview(req.contentType, req.params.id, ctx(req))));

/** Token-bound read of a working copy. No session: the token is the credential. Never cacheable or indexable. */
export const readPreviewToken = asyncHandler(async (req, res) => {
  const bearer = req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7) : undefined;
  const token = req.headers['x-preview-token'] ?? bearer ?? req.query.token;
  if (!token || typeof token !== 'string') throw AppError.unauthorized('Preview token required');
  res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' });
  ok(res, await readPreview(token));
});
