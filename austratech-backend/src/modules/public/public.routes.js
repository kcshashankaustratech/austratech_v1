import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middlewares/validate.js';
import { asyncHandler as h } from '../../core/asyncHandler.js';
import { AppError } from '../../core/AppError.js';
import { ok, pageMeta } from '../../core/response.js';
import { config } from '../../config/index.js';
import { pagination, parsePage, escapeRegex } from '../../utils/schemas.js';
import { ContentEntry } from '../content-engine/contentEntry.model.js';
import { toPublic } from '../content-engine/serialize.js';
import { findType, listTypes } from '../content-types/registry.service.js';
import { Term } from '../taxonomy/taxonomy.routes.js';
import { TAXONOMIES, isTaxonomyKnown } from '../content-types/taxonomies.config.js';
import { approvedCounts } from '../comments/comments.service.js';
import { expand } from './expand.js';

// Everything here reads the `live` snapshot only. Drafts and working copies are never queried.
async function available(key) {
  const type = await findType(key);
  if (!type?.publiclyAvailable) throw AppError.notFound('Content not found');
  return type.definition;
}
const present = (definition, docs) => expand(docs.map((d) => ({ definition, entry: toPublic(definition, d) })));
const cache = (_req, res, next) => { res.set('Cache-Control', 'public, max-age=60'); next(); };

/** ?page, ?limit, ?q, plus any public taxonomy field (term slug) or boolean field by its key. */
const list = h(async (req, res) => {
  const def = await available(req.params.type);
  const { page, limit, q, ...filters } = req.query;
  const filter = { type: def.key, live: { $ne: null } };
  for (const [key, value] of Object.entries(filters)) {
    const f = def.fields.find((x) => x.key === key && x.public && ['taxonomy', 'boolean'].includes(x.type));
    if (!f || typeof value !== 'string') throw AppError.badRequest(`Unknown filter: ${key}`);
    if (f.type === 'boolean') filter[`live.data.${key}`] = value === 'true';
    else {
      const term = await Term.findOne({ taxonomy: f.taxonomy, slug: value });
      filter[`live.data.${key}`] = term ? String(term._id) : { $in: [] };
    }
  }
  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    const fields = def.fields.filter((f) => f.searchable && f.public && f.type === 'text');
    filter.$or = fields.length ? fields.map((f) => ({ [`live.data.${f.key}`]: re })) : [{ _id: null }];
  }
  const { field = 'publishedAt', direction = 'desc' } = def.defaultSort ?? {};
  const sortKey = def.fields.some((f) => f.key === field) ? `live.data.${field}` : field === 'updatedAt' ? 'live.publishedAt' : field;
  const { skip } = parsePage({ page, limit });
  const [docs, total] = await Promise.all([
    ContentEntry.find(filter).sort({ [sortKey]: direction === 'asc' ? 1 : -1, _id: 1 }).skip(skip).limit(limit).lean(),
    ContentEntry.countDocuments(filter),
  ]);
  let items = await present(def, docs);
  if (def.key === 'blog-post') {
    const counts = await approvedCounts(docs.map((d) => d._id));
    items = items.map((item) => ({ ...item, commentCount: counts.get(item.id) ?? 0 }));
  }
  ok(res, items, pageMeta({ page, limit, total }));
});

const one = (typeOf) => h(async (req, res) => {
  const def = await available(typeOf(req));
  const doc = await ContentEntry.findOne({ type: def.key, 'live.slug': req.params.slug, live: { $ne: null } }).lean();
  if (!doc) throw AppError.notFound('Content not found');
  ok(res, (await present(def, [doc]))[0]);
});

/**
 * Taxonomies that visitors can see: those used by a public taxonomy field of a publicly available type.
 * Returns [{ key, fields: [{ type, field }] }].
 */
async function publicTaxonomies() {
  const used = new Map();
  for (const type of (await listTypes()).filter((t) => t.publiclyAvailable)) {
    for (const f of type.definition.fields) {
      if (f.type !== 'taxonomy' || !f.public || !isTaxonomyKnown(f.taxonomy)) continue;
      used.set(f.taxonomy, [...(used.get(f.taxonomy) ?? []), { type: type.key, field: f.key }]);
    }
  }
  return used;
}

/** Number of LIVE entries per term id, across every type/field that uses the taxonomy. */
async function termCounts(fields) {
  const counts = new Map();
  for (const { type, field } of fields) {
    const rows = await ContentEntry.aggregate([
      { $match: { type, live: { $ne: null } } },
      { $project: { _id: 0, term: `$live.data.${field}` } },
      { $unwind: '$term' }, // single-value fields pass through, multi-value fields count once per term
      { $group: { _id: '$term', n: { $sum: 1 } } },
    ]);
    for (const row of rows) counts.set(String(row._id), (counts.get(String(row._id)) ?? 0) + row.n);
  }
  return counts;
}

const taxonomyList = h(async (_req, res) => {
  const used = await publicTaxonomies();
  ok(res, [...used.keys()].map((key) => ({ key, name: TAXONOMIES[key].name })));
});

const taxonomyTerms = h(async (req, res) => {
  const fields = (await publicTaxonomies()).get(req.params.taxonomy);
  if (!fields) throw AppError.notFound('Taxonomy not found');
  const [terms, counts] = await Promise.all([Term.find({ taxonomy: req.params.taxonomy }).sort({ name: 1 }).lean(), termCounts(fields)]);
  // No ids, timestamps or other internals: only what the site needs to render links and pages.
  const items = terms.map((t) => ({ name: t.name, slug: t.slug, ...(t.description && { description: t.description }), count: counts.get(String(t._id)) ?? 0 }));
  ok(res, req.query.inUse ? items.filter((t) => t.count > 0) : items);
});

async function siteUrls() {
  const urls = new Map(['/', '/contact-us', '/privacy'].map((p) => [p, null]));
  for (const type of (await listTypes()).filter((t) => t.publiclyAvailable)) {
    const { publicRoute, listTemplate, detailTemplate } = type.definition.presentation;
    if (!publicRoute) continue;
    if (listTemplate) urls.set(publicRoute, null);
    if (!detailTemplate) continue;
    const docs = await ContentEntry.find({ type: type.key, live: { $ne: null }, 'live.data.seo.noIndex': { $ne: true } }, 'live.slug live.publishedAt').lean();
    for (const { live } of docs) {
      const path = type.key === 'page' && live.slug === 'home' ? '/' : `${publicRoute.replace(/\/$/, '')}/${live.slug}`;
      urls.set(path, live.publishedAt);
    }
  }
  return urls;
}
const site = () => (config.publicSiteUrl ?? '').replace(/\/$/, '');
const xml = (s) => s.replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`);

const r = Router();
r.use(cache);
r.get('/content/:type', validate({ query: pagination.extend({ q: z.string().trim().max(100).optional() }).loose() }), list);
r.get('/content/:type/:slug', one((req) => req.params.type));
r.get('/taxonomies', taxonomyList);
r.get('/taxonomies/:taxonomy', validate({ query: z.object({ inUse: z.enum(['true', 'false']).transform((v) => v === 'true').optional() }) }), taxonomyTerms);
r.get('/pages/:slug', one(() => 'page'));
r.get('/sitemap.xml', h(async (_req, res) => {
  const body = [...(await siteUrls())].map(([p, at]) => `<url><loc>${xml(site() + p)}</loc>${at ? `<lastmod>${at.toISOString()}</lastmod>` : ''}</url>`).join('');
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${body}</urlset>`);
}));
// Only the production site should be indexed.
r.get('/robots.txt', (_req, res) => res.type('text/plain').send(config.isProd ? `User-agent: *\nAllow: /\nSitemap: ${site()}/sitemap.xml\n` : 'User-agent: *\nDisallow: /\n'));
export default r;
