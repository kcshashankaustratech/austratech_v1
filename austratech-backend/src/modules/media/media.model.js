import mongoose from 'mongoose';
import { toJSONPlugin } from '../../db/plugins/toJSON.js';

const { Schema } = mongoose;
const variant = new Schema({ width: Number, height: Number, key: String, url: String }, { _id: false });

/** `kind`, `width` and `height` are read by content-engine/references.js. */
const schema = new Schema(
  {
    kind: { type: String, enum: ['image', 'file'], required: true },
    filename: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    width: Number,
    height: Number,
    alt: { type: String, default: '' },
    decorative: { type: Boolean, default: false },
    title: { type: String, default: '' },
    caption: { type: String, default: '' },
    key: { type: String, required: true },
    url: { type: String, required: true },
    variants: [variant],
    uploadedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true, collection: 'media_assets' },
);
schema.index({ kind: 1, createdAt: -1 });
schema.plugin(toJSONPlugin);
export const MediaAsset = mongoose.model('MediaAsset', schema);
