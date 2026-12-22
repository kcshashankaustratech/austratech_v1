import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { validate } from '../../middlewares/validate.js';
import { publicFormLimiter } from '../../middlewares/rateLimiter.js';
import { trustedOrigin } from '../../middlewares/trustedOrigin.js';
import { asyncHandler as h } from '../../core/asyncHandler.js';
import { AppError } from '../../core/AppError.js';
import { ok, noContent, pageMeta } from '../../core/response.js';
import { idParams, objectId, pagination, parsePage, escapeRegex } from '../../utils/schemas.js';
import { toJSONPlugin } from '../../db/plugins/toJSON.js';
import { User } from '../users/user.model.js';
import { guard, log } from '../site.js';
import { submission } from './enquiries.validation.js';
import { notifyTeam } from './enquiries.service.js';

const RETENTION_MONTHS = 24; // proposed default, subject to legal advice
const STATUSES = ['new', 'in-progress', 'closed', 'spam'];
const schema = new mongoose.Schema({
  name: String, company: String, email: String, phone: String, message: String, consentAt: Date,
  status: { type: String, enum: STATUSES, default: 'new' },
  assignee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  expiresAt: Date,
}, { timestamps: true, collection: 'enquiries' });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
schema.index({ status: 1, createdAt: -1 });
schema.plugin(toJSONPlugin);
export const Enquiry = mongoose.model('Enquiry', schema);

export const publicEnquiries = Router().post('/', publicFormLimiter, trustedOrigin, validate({ body: submission }), h(async (req, res) => {
  const { website, consent, ...data } = req.body;
  if (!website) { // honeypot: bots get the same answer, nothing is stored
    const expiresAt = new Date();
    expiresAt.setUTCMonth(expiresAt.getUTCMonth() + RETENTION_MONTHS);
    await Enquiry.create({ ...data, consentAt: new Date(), expiresAt });
    await notifyTeam(data, req.log);
  }
  res.status(201).json({ data: { received: true } });
}));

const query = pagination.extend({ status: z.enum(STATUSES).optional(), q: z.string().trim().max(100).optional() });
const update = z.strictObject({ status: z.enum(STATUSES), assignee: objectId.nullable() }).partial();
const byId = validate({ params: idParams });
const found = (doc) => { if (!doc) throw AppError.notFound('Enquiry not found'); return doc; };

const r = Router();
r.use(guard('enquiries.manage'));
r.get('/', validate({ query }), h(async (req, res) => {
  const { status, q, page, limit } = req.query;
  const re = q && new RegExp(escapeRegex(q), 'i');
  const filter = { ...(status && { status }), ...(re && { $or: [{ name: re }, { email: re }, { company: re }, { phone: re }] }) };
  const { skip } = parsePage({ page, limit });
  const [items, total] = await Promise.all([Enquiry.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit), Enquiry.countDocuments(filter)]);
  ok(res, items, pageMeta({ page, limit, total }));
}));
r.get('/:id', byId, h(async (req, res) => ok(res, found(await Enquiry.findById(req.params.id)))));
r.patch('/:id', byId, validate({ body: update }), h(async (req, res) => {
  if (req.body.assignee && !(await User.exists({ _id: req.body.assignee, status: 'active' }))) throw AppError.validation('Assignee must be an active user');
  const doc = found(await Enquiry.findByIdAndUpdate(req.params.id, req.body, { returnDocument: 'after' }));
  await log(req, 'enquiry.updated', 'enquiry', doc._id, req.body);
  ok(res, doc);
}));
r.delete('/:id', byId, h(async (req, res) => {
  found(await Enquiry.findByIdAndDelete(req.params.id));
  await log(req, 'enquiry.deleted', 'enquiry', req.params.id);
  noContent(res);
}));
export default r;
