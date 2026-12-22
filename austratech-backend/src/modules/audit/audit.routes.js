import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireSystem } from '../../middlewares/authorize.js';
import { validate } from '../../middlewares/validate.js';
import { asyncHandler } from '../../core/asyncHandler.js';
import { ok, pageMeta } from '../../core/response.js';
import { objectId, pagination } from '../../utils/schemas.js';
import * as service from './audit.service.js';

const query = pagination.extend({
  actor: objectId.optional(),
  action: z.string().trim().max(100).optional(),
  targetType: z.string().trim().max(50).optional(),
  targetId: z.string().trim().max(100).optional(),
  outcome: z.enum(['success', 'failure']).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

const r = Router();
r.use(authenticate, requireSystem('audit.view'));
r.get('/', validate({ query }), asyncHandler(async (req, res) => {
  const { items, total } = await service.list(req.query);
  ok(res, items, pageMeta({ page: req.query.page, limit: req.query.limit, total }));
}));
export default r;
