import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { validate } from '../../middlewares/validate.js';
import { asyncHandler as h } from '../../core/asyncHandler.js';
import { AppError } from '../../core/AppError.js';
import { ok } from '../../core/response.js';
import { objectId } from '../../utils/schemas.js';
import { MediaAsset } from '../media/media.model.js';
import { guard, log } from '../site.js';

export const Setting = mongoose.model('Setting', new mongoose.Schema({ _id: String, value: mongoose.Schema.Types.Mixed }, { timestamps: true, collection: 'site_settings' }));
export const getSettings = async () => (await Setting.findById('site').lean())?.value ?? {};

const text = (max) => z.string().trim().max(max);
const url = z.url({ protocol: /^https$/ }).or(z.literal(''));
const email = z.email().or(z.literal(''));
const body = z.strictObject({
  companyName: text(80), tagline: text(120), email, phone: text(30), address: text(300), footerText: text(300),
  social: z.strictObject({ linkedin: url, facebook: url, instagram: url, x: url, youtube: url }).partial(),
  logo: objectId.nullable(),
  enquiryRecipient: email,
  commentsAutoApprove: z.boolean(),
}).partial();

export const publicSettings = Router().get('/', h(async (_req, res) => {
  const { enquiryRecipient, commentsAutoApprove, ...safe } = await getSettings();
  ok(res, safe);
}));
const r = Router();
r.use(guard('settings.manage'));
r.get('/', h(async (_req, res) => ok(res, await getSettings())));
r.patch('/', validate({ body }), h(async (req, res) => {
  if (req.body.logo && !(await MediaAsset.exists({ _id: req.body.logo, kind: 'image' }))) {
    throw AppError.validation('Logo must be an existing image', [{ path: 'logo', message: 'Not found' }]);
  }
  const value = { ...(await getSettings()), ...req.body };
  await Setting.findByIdAndUpdate('site', { value }, { upsert: true });
  await log(req, 'settings.updated', 'settings', 'site', { fields: Object.keys(req.body) });
  ok(res, value);
}));
export default r;
