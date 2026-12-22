import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { authenticate } from '../../middlewares/authenticate.js';
import { validate } from '../../middlewares/validate.js';
import { asyncHandler as h } from '../../core/asyncHandler.js';
import { AppError } from '../../core/AppError.js';
import { ok, created, noContent } from '../../core/response.js';
import { objectId } from '../../utils/schemas.js';
import { TAXONOMIES, isTaxonomyKnown } from '../content-types/taxonomies.config.js';
import { slugify } from '../content-engine/slug.js';
import { ContentEntry } from '../content-engine/contentEntry.model.js';
import { toJSONPlugin } from '../../db/plugins/toJSON.js';
import { log } from '../site.js';

const schema = new mongoose.Schema({ taxonomy: String, name: String, slug: String, description: String }, { timestamps: true, collection: 'taxonomy_terms' });
schema.index({ taxonomy: 1, slug: 1 }, { unique: true });
schema.plugin(toJSONPlugin);
export const Term = mongoose.model('TaxonomyTerm', schema);

const body = z.strictObject({ name: z.string().trim().min(1).max(60), slug: z.string().trim().max(80).optional(), description: z.string().trim().max(300).optional() });
const manage = (req, _res, next) => next(req.access.hasSystem('taxonomy.manage') ? undefined : AppError.forbidden());
const known = (req, _res, next) => next(isTaxonomyKnown(req.params.taxonomy) ? undefined : AppError.notFound('Unknown taxonomy'));
const params = validate({ params: z.object({ taxonomy: z.string(), id: objectId }) });
const clean = (data) => {
  if (data.name === undefined && data.slug === undefined) return data;
  const slug = slugify(data.slug || data.name || '', 80);
  if (!slug) throw AppError.validation('A slug with letters or numbers is required', [{ path: 'slug', message: 'Required' }]);
  return { ...data, slug };
};
const find = async ({ taxonomy, id }) => {
  const term = await Term.findOne({ _id: id, taxonomy });
  if (!term) throw AppError.notFound('Term not found');
  return term;
};

const r = Router();
r.use(authenticate);
r.get('/', (_req, res) => ok(res, Object.entries(TAXONOMIES).map(([key, t]) => ({ key, ...t }))));
r.get('/:taxonomy', known, h(async (req, res) => ok(res, await Term.find({ taxonomy: req.params.taxonomy }).sort({ name: 1 }))));
r.post('/:taxonomy', manage, known, validate({ body }), h(async (req, res) => {
  const term = await Term.create({ ...clean(req.body), taxonomy: req.params.taxonomy });
  await log(req, 'taxonomy.created', 'term', term._id);
  created(res, term);
}));
r.patch('/:taxonomy/:id', manage, known, params, validate({ body: body.partial() }), h(async (req, res) => {
  const term = await find(req.params);
  // Renaming keeps the slug (public URLs) unless a new slug is sent.
  term.set(req.body.slug === undefined ? req.body : clean(req.body));
  await term.save();
  await log(req, 'taxonomy.updated', 'term', term._id);
  ok(res, term);
}));
r.delete('/:taxonomy/:id', manage, known, params, h(async (req, res) => {
  const term = await find(req.params);
  if (await ContentEntry.exists({ $or: [{ refIds: term._id }, { liveRefIds: term._id }] })) throw AppError.conflict('This term is in use by content entries');
  await term.deleteOne();
  await log(req, 'taxonomy.deleted', 'term', term._id);
  noContent(res);
}));
export default r;
