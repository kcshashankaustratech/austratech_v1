import { MediaAsset } from './media.model.js';
import { ContentEntry } from '../content-engine/contentEntry.model.js';
import { AppError } from '../../core/AppError.js';
import { escapeRegex, parsePage } from '../../utils/schemas.js';
import { inspect, store, removeFiles, keysOf } from './processing.js';
import { Setting } from '../settings/settings.routes.js';
import { refreshSite } from '../content-engine/revalidate.js';
import * as audit from '../audit/audit.service.js';
import { AUDIT } from '../audit/audit.actions.js';

const log = (req, action, asset) =>
  audit.record({ actor: req.user, action, targetType: 'media', targetId: asset._id, metadata: { filename: asset.filename }, ctx: audit.ctxFrom(req) });

const usedBy = (id) => ({ $or: [{ refIds: id }, { liveRefIds: id }] });

function requireAlt({ kind, alt, decorative }) {
  if (kind === 'image' && !decorative && !alt) {
    throw AppError.validation('Alt text is required unless the image is decorative', [{ path: 'alt', message: 'Required' }]);
  }
}

export async function get(id) {
  const asset = await MediaAsset.findById(id);
  if (!asset) throw AppError.notFound('Media asset not found');
  return asset;
}

export async function list({ page, limit, q, kind }) {
  const filter = {};
  if (kind) filter.kind = kind;
  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ filename: re }, { title: re }, { alt: re }];
  }
  const { skip } = parsePage({ page, limit });
  const [items, total] = await Promise.all([
    MediaAsset.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit),
    MediaAsset.countDocuments(filter),
  ]);
  return { items, total };
}

export async function upload(req) {
  const file = await inspect(req.file.buffer);
  requireAlt({ kind: file.kind, ...req.body });
  const stored = await store(file);
  let asset;
  try {
    asset = await MediaAsset.create({ ...req.body, ...stored, filename: req.file.originalname.slice(0, 200), uploadedBy: req.user._id });
  } catch (err) {
    await removeFiles(keysOf(stored), req.log);
    throw err;
  }
  await log(req, AUDIT.MEDIA_UPLOADED, asset);
  return asset;
}

export async function update(req) {
  const asset = await get(req.params.id);
  if (!req.access.hasSystem('media.manage') && !asset.uploadedBy.equals(req.user._id)) throw AppError.forbidden();
  asset.set(req.body);
  requireAlt(asset);
  await asset.save();
  await log(req, AUDIT.MEDIA_UPDATED, asset);
  void refreshSite('media');
  return asset;
}

/** Keeps the id, so every reference stays valid. New file keys avoid stale CDN copies. */
export async function replace(req) {
  const asset = await get(req.params.id);
  const file = await inspect(req.file.buffer);
  if (file.kind !== asset.kind) throw AppError.conflict('The replacement must be the same kind of file');
  if (asset.kind === 'image' && (await ContentEntry.exists(usedBy(asset._id)))) {
    // Fields that use this image have size and ratio rules, so the new one must not break them.
    const sameRatio = Math.abs(file.width / file.height / (asset.width / asset.height) - 1) <= 0.01;
    if (!sameRatio || file.width < asset.width) {
      throw AppError.conflict(`This image is in use: the replacement needs the same aspect ratio and a width of at least ${asset.width}px`);
    }
  }
  const oldKeys = keysOf(asset.toObject());
  const stored = await store(file);
  try {
    asset.set({ ...stored, filename: req.file.originalname.slice(0, 200) });
    await asset.save();
  } catch (err) {
    await removeFiles(keysOf(stored), req.log);
    throw err;
  }
  await removeFiles(oldKeys, req.log);
  void refreshSite('media');
  await log(req, AUDIT.MEDIA_REPLACED, asset);
  return asset;
}

export async function usage(id) {
  await get(id);
  const entries = await ContentEntry.find(usedBy(id), 'type slug status').limit(100).lean();
  return entries.map((e) => ({ id: String(e._id), type: e.type, slug: e.slug, status: e.status }));
}

export async function remove(req) {
  const asset = await get(req.params.id);
  const entries = await usage(asset._id);
  if (await Setting.exists({ 'value.logo': String(asset._id) })) throw AppError.conflict('This image is the site logo and cannot be deleted');
  if (entries.length) {
    throw AppError.conflict('This file is in use and cannot be deleted', entries.map((e) => ({ path: `${e.type}/${e.id}`, message: e.slug ?? e.status })));
  }
  await asset.deleteOne();
  await removeFiles(keysOf(asset.toObject()), req.log);
  await log(req, AUDIT.MEDIA_DELETED, asset);
}
