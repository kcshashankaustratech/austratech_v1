import { asyncHandler } from '../../core/asyncHandler.js';
import { created, noContent, ok } from '../../core/response.js';
import { ctxFrom } from '../audit/audit.service.js';
import * as service from './roles.service.js';

export const list = asyncHandler(async (_req, res) => ok(res, await service.list()));
export const get = asyncHandler(async (req, res) => ok(res, await service.get(req.params.id)));
export const create = asyncHandler(async (req, res) => created(res, await service.create(req.body, req.user, ctxFrom(req))));
export const update = asyncHandler(async (req, res) => ok(res, await service.update(req.params.id, req.body, req.user, ctxFrom(req))));
export const remove = asyncHandler(async (req, res) => {
  await service.remove(req.params.id, req.user, ctxFrom(req));
  noContent(res);
});
