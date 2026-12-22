import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { validate } from '../../middlewares/validate.js';
import { asyncHandler as h } from '../../core/asyncHandler.js';
import { AppError } from '../../core/AppError.js';
import { ok, created, noContent } from '../../core/response.js';
import { idParams } from '../../utils/schemas.js';
import { toJSONPlugin } from '../../db/plugins/toJSON.js';
import { contentEvents, EVENTS } from '../content-engine/events.js';
import { contentTypeDefinitions } from '../content-types/definitions/index.js';
import { guard, log } from '../site.js';

const schema = new mongoose.Schema({ from: { type: String, unique: true }, to: String, status: Number }, { timestamps: true, collection: 'redirects' });
schema.plugin(toJSONPlugin);
export const Redirect = mongoose.model('Redirect', schema);

/** Refuses loops and collapses chains, so every redirect is a single hop. */
export async function saveRedirect(from, to, status = 301) {
  let target = to;
  for (let hops = 0; ; hops += 1) {
    if (target === from || hops > 20) throw AppError.conflict('This redirect would create a loop');
    const next = await Redirect.findOne({ from: target });
    if (!next) break;
    target = next.to;
  }
  const doc = await Redirect.findOneAndUpdate({ from }, { to: target, status }, { upsert: true, returnDocument: 'after' });
  await Redirect.updateMany({ to: from }, { to: target });
  return doc;
}

contentEvents.on(EVENTS.SLUG_CHANGED, async ({ type, from, to }) => {
  const publicRoute = contentTypeDefinitions.find((d) => d.key === type)?.presentation?.publicRoute;
  if (!publicRoute) return;
  const route = publicRoute.replace(/\/$/, '');
  await Redirect.deleteOne({ from: `${route}/${to}` }); // the new URL is a real page again
  await saveRedirect(`${route}/${from}`, `${route}/${to}`);
});

// Internal paths only, so the site can never be used as an open redirector.
const path = z.string().trim().max(500).regex(/^\/(?![/\\])[^\s?#\\]*$/, 'Use a site path such as /about-us').transform((p) => p.replace(/(.)\/+$/, '$1'));
const body = z.strictObject({ from: path, to: path, status: z.union([z.literal(301), z.literal(302)]).default(301) });
const list = h(async (_req, res) => ok(res, await Redirect.find().sort({ from: 1 })));

export const publicRedirects = Router().get('/', list);
const r = Router();
r.use(guard('seo.manage'));
r.get('/', list);
r.post('/', validate({ body }), h(async (req, res) => {
  const doc = await saveRedirect(req.body.from, req.body.to, req.body.status);
  await log(req, 'redirect.saved', 'redirect', doc._id);
  created(res, doc);
}));
r.delete('/:id', validate({ params: idParams }), h(async (req, res) => {
  if (!(await Redirect.findByIdAndDelete(req.params.id))) throw AppError.notFound('Redirect not found');
  await log(req, 'redirect.deleted', 'redirect', req.params.id);
  noContent(res);
}));
export default r;
