import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { validate } from '../../middlewares/validate.js';
import { asyncHandler as h } from '../../core/asyncHandler.js';
import { ok } from '../../core/response.js';
import { guard, log } from '../site.js';

/** Developer-defined locations. Nesting is limited to one level of children. */
export const LOCATIONS = ['header', 'footer'];
const Menu = mongoose.model('Menu', new mongoose.Schema({ _id: String, items: [mongoose.Schema.Types.Mixed] }, { timestamps: true, collection: 'menus' }));

const link = {
  label: z.string().trim().min(1).max(40),
  url: z.string().trim().max(500).regex(/^(\/(?![/\\])[^\s\\]*|https:\/\/[^\s]+|mailto:[^\s]+|tel:\+?[\d-]+)$/, 'Use /path, https://, mailto: or tel:'),
  newTab: z.boolean().default(false),
};
const body = z.strictObject({ items: z.array(z.strictObject({ ...link, children: z.array(z.strictObject(link)).max(10).default([]) })).max(12) });
const params = z.object({ location: z.enum(LOCATIONS) });
const read = h(async (req, res) => ok(res, { location: req.params.location, items: (await Menu.findById(req.params.location).lean())?.items ?? [] }));

export const publicMenus = Router().get('/:location', validate({ params }), read);
const r = Router();
r.use(guard('menus.manage'));
r.get('/:location', validate({ params }), read);
// The whole menu is saved at once; array order is display order.
r.put('/:location', validate({ params, body }), h(async (req, res) => {
  await Menu.findByIdAndUpdate(req.params.location, { items: req.body.items }, { upsert: true });
  await log(req, 'menu.updated', 'menu', req.params.location);
  ok(res, { location: req.params.location, items: req.body.items });
}));
export default r;
