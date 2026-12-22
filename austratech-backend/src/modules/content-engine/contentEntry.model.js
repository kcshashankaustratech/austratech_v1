import mongoose from 'mongoose';
import { toJSONPlugin } from '../../db/plugins/toJSON.js';
import { STATUSES } from './workflow.js';
import { TYPE_KEY } from '../content-types/definition.schema.js';

const { Schema } = mongoose;

// The last published snapshot. The public API reads ONLY this, never the working copy.
const liveSchema = new Schema(
  {
    slug: String,
    data: { type: Schema.Types.Mixed, default: {} },
    version: Number, // entry revision that was published
    typeVersion: Number,
    publishedAt: Date,
    publishedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { _id: false, minimize: false },
);

/**
 * One document per content entry, for every content type. `data` holds the validated field values
 * (shape defined by the type's definition at `typeVersion`); everything else is shared CMS metadata.
 */
const schema = new Schema(
  {
    type: { type: String, required: true, match: TYPE_KEY },
    typeVersion: { type: Number, required: true },
    slug: { type: String },
    status: { type: String, enum: STATUSES, default: 'draft' },
    data: { type: Schema.Types.Mixed, default: {} },
    version: { type: Number, default: 1 }, // working-copy revision; also the optimistic-lock token
    searchText: { type: String, select: false },

    author: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    publishedAt: Date, // first publication; kept across republishes
    reviewNote: String,

    live: { type: liveSchema, default: null },
    slugHistory: { type: [new Schema({ slug: String, at: Date }, { _id: false })], default: [] },

    // Every entry/term/media id this entry points at. Powers "in use" checks (media delete, entry delete).
    refIds: { type: [Schema.Types.ObjectId], default: [] },
    liveRefIds: { type: [Schema.Types.ObjectId], default: [] },
  },
  { timestamps: true, minimize: false, collection: 'content_entries' },
);

/** Shared with migrations/20261214010000-content-engine-indexes.js (production runs with autoIndex off). */
export const ENTRY_INDEXES = [
  { key: { type: 1, slug: 1 }, options: { name: 'type_slug_unique', unique: true, partialFilterExpression: { slug: { $type: 'string' } } } },
  { key: { type: 1, 'live.slug': 1 }, options: { name: 'type_liveSlug_unique', unique: true, partialFilterExpression: { 'live.slug': { $type: 'string' } } } },
  { key: { type: 1, status: 1, updatedAt: -1 }, options: { name: 'type_status_updated' } },
  { key: { type: 1, author: 1, updatedAt: -1 }, options: { name: 'type_author_updated' } },
  { key: { type: 1, publishedAt: -1 }, options: { name: 'type_published' } },
  { key: { refIds: 1 }, options: { name: 'refIds' } },
  { key: { liveRefIds: 1 }, options: { name: 'liveRefIds' } },
];
for (const { key, options } of ENTRY_INDEXES) schema.index(key, options);

schema.plugin(toJSONPlugin, { private: ['searchText'] });
export const ContentEntry = mongoose.model('ContentEntry', schema);

/** Immutable history: one row per saved change to the working copy (create, edit, restore). */
const versionSchema = new Schema(
  {
    entry: { type: Schema.Types.ObjectId, required: true }, // not a ref: history outlives a deleted entry
    type: { type: String, required: true },
    typeVersion: Number,
    version: { type: Number, required: true },
    slug: String,
    data: { type: Schema.Types.Mixed, default: {} },
    action: { type: String, enum: ['create', 'update', 'restore', 'duplicate'], required: true },
    summary: { type: String, maxlength: 200 },
    by: { type: Schema.Types.ObjectId, ref: 'User' },
    byEmail: String, // snapshot: attribution survives account changes
  },
  { timestamps: { createdAt: true, updatedAt: false }, minimize: false, collection: 'content_entry_versions' },
);
versionSchema.index({ entry: 1, version: 1 }, { unique: true });

const blocked = () => { throw new Error('Content revisions are append-only'); };
versionSchema.pre('save', function guard() { if (!this.isNew) blocked(); });
versionSchema.pre(/^(update|delete|replace|findOneAnd)/, blocked);

versionSchema.plugin(toJSONPlugin);
export const ContentEntryVersion = mongoose.model('ContentEntryVersion', versionSchema);
