import mongoose from 'mongoose';
import { toJSONPlugin } from '../../db/plugins/toJSON.js';
import { STATUSES } from './comments.validation.js';

const { Schema } = mongoose;

const schema = new Schema({
  post: { type: Schema.Types.ObjectId, ref: 'ContentEntry', required: true },
  postSlug: String, // slug at the time of writing; lookups use `post`, which survives slug changes
  name: String,
  email: String,
  body: String,
  status: { type: String, enum: STATUSES, default: 'pending' },
  consentAt: Date,
  ipHash: String,
  userAgent: String,
  moderatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  moderatedAt: Date,
  purgeAt: Date, // set only while marked as spam; the TTL index deletes the comment then
}, { timestamps: true, collection: 'comments' });

// Keep in step with migrations/20261216000000-comments.js (production runs with autoIndex off).
schema.index({ post: 1, status: 1, createdAt: 1 });
schema.index({ status: 1, createdAt: -1 });
schema.index({ email: 1 });
schema.index({ purgeAt: 1 }, { expireAfterSeconds: 0 });

schema.plugin(toJSONPlugin, { private: ['ipHash', 'purgeAt'] });
export const Comment = mongoose.model('Comment', schema);
