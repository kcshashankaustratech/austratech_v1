import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireSystem } from '../../middlewares/authorize.js';
import { validate } from '../../middlewares/validate.js';
import { asyncHandler } from '../../core/asyncHandler.js';
import { AppError } from '../../core/AppError.js';
import { ok, created, noContent, pageMeta } from '../../core/response.js';
import { idParams, pagination } from '../../utils/schemas.js';
import { MAX_UPLOAD_BYTES } from './processing.js';
import * as s from './media.service.js';

const text = (max) => z.string().trim().max(max);
const fields = { alt: text(200), title: text(120), caption: text(300), decorative: z.union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')]) };
const metadata = z.strictObject(fields).partial();
const listQuery = pagination.extend({ q: text(100).optional(), kind: z.enum(['image', 'file']).optional() });

const multipart = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 10 }, defParamCharset: 'utf8' }).single('file');
const file = (req, res, next) => multipart(req, res, (err) => {
  if (err?.code === 'LIMIT_FILE_SIZE') return next(new AppError(413, 'PAYLOAD_TOO_LARGE', 'Files must be 10 MB or smaller'));
  if (err) return next(AppError.badRequest('Invalid upload: send one file in the "file" field'));
  if (!req.file) return next(AppError.validation('A file is required', [{ path: 'file', message: 'Required' }]));
  req.body ??= {};
  next();
});

/** Anyone who writes content needs the library, even without media.manage (e.g. Authors). */
const canUse = (req, _res, next) => {
  const writes = req.access.roles.some((r) => r.contentPermissions?.some((p) => p.actions.includes('create') || p.actions.includes('edit')));
  next(writes || req.access.hasSystem('media.manage') ? undefined : AppError.forbidden());
};
const manage = requireSystem('media.manage');
const byId = validate({ params: idParams });

const r = Router();
r.use(authenticate, canUse);
r.get('/', validate({ query: listQuery }), asyncHandler(async (req, res) => {
  const { items, total } = await s.list(req.query);
  ok(res, items, pageMeta({ ...req.query, total }));
}));
r.post('/', file, validate({ body: metadata }), asyncHandler(async (req, res) => created(res, await s.upload(req))));
r.get('/:id', byId, asyncHandler(async (req, res) => ok(res, await s.get(req.params.id))));
r.get('/:id/usage', byId, asyncHandler(async (req, res) => ok(res, await s.usage(req.params.id))));
r.patch('/:id', validate({ params: idParams, body: metadata }), asyncHandler(async (req, res) => ok(res, await s.update(req))));
r.put('/:id/file', manage, byId, file, asyncHandler(async (req, res) => ok(res, await s.replace(req))));
r.delete('/:id', manage, byId, asyncHandler(async (req, res) => { await s.remove(req); noContent(res); }));
export default r;
