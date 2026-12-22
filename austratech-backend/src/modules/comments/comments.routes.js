import { Router } from 'express';
import { validate } from '../../middlewares/validate.js';
import { commentFormLimiter } from '../../middlewares/rateLimiter.js';
import { trustedOrigin } from '../../middlewares/trustedOrigin.js';
import { asyncHandler as h } from '../../core/asyncHandler.js';
import { ok, noContent } from '../../core/response.js';
import { idParams } from '../../utils/schemas.js';
import { ctxFrom } from '../audit/audit.service.js';
import { guard } from '../site.js';
import * as service from './comments.service.js';
import { adminQuery, erasure, moderation, publicQuery, submission } from './comments.validation.js';

export const publicComments = Router();
publicComments.post('/', commentFormLimiter, trustedOrigin, validate({ body: submission }), h(async (req, res) => {
  // Honeypot: bots get the same answer, nothing is stored.
  if (!req.body.website) await service.submit(req.body, { ip: req.ip, userAgent: req.get('user-agent'), log: req.log });
  res.status(201).json({ data: { received: true } });
}));
publicComments.get('/', validate({ query: publicQuery }), h(async (req, res) => {
  const { items, meta } = await service.listPublic(req.query);
  res.set('Cache-Control', 'public, max-age=60');
  ok(res, items, meta);
}));

const context = (req) => ({ user: req.user, audit: ctxFrom(req) });
const byId = validate({ params: idParams });

const r = Router();
r.use(guard('comments.manage'));
r.get('/', validate({ query: adminQuery }), h(async (req, res) => {
  const { items, meta } = await service.listAdmin(req.query);
  ok(res, items, meta);
}));
r.get('/summary', h(async (_req, res) => ok(res, { pending: await service.pendingCount() })));
// POST with a body, so the email address does not end up in URLs and request logs.
r.post('/erase', validate({ body: erasure }), h(async (req, res) => ok(res, await service.erase(req.body.email, context(req)))));
r.patch('/:id', byId, validate({ body: moderation }), h(async (req, res) => ok(res, await service.moderate(req.params.id, req.body.status, context(req)))));
r.delete('/:id', byId, h(async (req, res) => {
  await service.remove(req.params.id, context(req));
  noContent(res);
}));
export default r;
