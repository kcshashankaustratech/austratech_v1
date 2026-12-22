import { asyncHandler } from '../../core/asyncHandler.js';
import { ok } from '../../core/response.js';
import { ctxFrom } from '../audit/audit.service.js';
import * as registry from './registry.service.js';
import * as service from './contentTypes.service.js';

export const list = asyncHandler(async (req, res) => ok(res, await service.list(req.access)));
export const get = asyncHandler(async (req, res) => ok(res, await service.get(req.params.key, req.access)));
export const fieldTypes = asyncHandler(async (_req, res) => ok(res, service.fieldTypes()));
export const versions = asyncHandler(async (req, res) => ok(res, await service.versions(req.params.key)));
export const version = asyncHandler(async (req, res) => ok(res, await service.version(req.params.key, req.params.version)));

const toggle = (enabled) =>
  asyncHandler(async (req, res) => {
    await registry.setEnabled(req.params.key, enabled, req.user, ctxFrom(req));
    ok(res, await service.get(req.params.key, req.access));
  });
export const enable = toggle(true);
export const disable = toggle(false);
