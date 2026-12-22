import { asyncHandler } from '../../core/asyncHandler.js';
import { created, ok, pageMeta } from '../../core/response.js';
import { toPublicUser } from '../auth/auth.serializer.js';
import { ctxFrom } from '../audit/audit.service.js';
import * as service from './users.service.js';

export const list = asyncHandler(async (req, res) => {
  const { items, total } = await service.list(req.query);
  ok(res, items.map(toPublicUser), pageMeta({ page: req.query.page, limit: req.query.limit, total }));
});
export const get = asyncHandler(async (req, res) => ok(res, toPublicUser(await service.get(req.params.id))));
export const create = asyncHandler(async (req, res) => created(res, toPublicUser(await service.create(req.body, req.user, ctxFrom(req)))));
export const update = asyncHandler(async (req, res) => ok(res, toPublicUser(await service.update(req.params.id, req.body, req.user, ctxFrom(req)))));
export const setPassword = asyncHandler(async (req, res) => ok(res, toPublicUser(await service.setUserPassword(req.params.id, req.body, req.user, ctxFrom(req)))));
export const deactivate = asyncHandler(async (req, res) => ok(res, toPublicUser(await service.deactivate(req.params.id, req.user, ctxFrom(req)))));
export const reactivate = asyncHandler(async (req, res) => ok(res, toPublicUser(await service.reactivate(req.params.id, req.user, ctxFrom(req)))));
export const resetMfa = asyncHandler(async (req, res) => ok(res, toPublicUser(await service.resetUserMfa(req.params.id, req.user, ctxFrom(req)))));
