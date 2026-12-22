import mongoose from 'mongoose';
import { toJSONPlugin } from '../../db/plugins/toJSON.js';
import { TYPE_KEY } from './definition.schema.js';

const lastChange = new mongoose.Schema({ summary: [String], breaking: Boolean, at: Date }, { _id: false });

/**
 * The runtime registry. Definitions are authored in code (src/modules/content-types/definitions)
 * and synced here at deploy time; the app reads this collection so every instance agrees on one
 * versioned schema. `enabled` is operational state and is never overwritten by a sync.
 */
const schema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, match: TYPE_KEY },
    name: { type: String, required: true },
    pluralName: { type: String, required: true },
    definition: { type: mongoose.Schema.Types.Mixed, required: true },
    definitionHash: { type: String, required: true },
    version: { type: Number, required: true, min: 1, default: 1 },
    enabled: { type: Boolean, default: true },
    retired: { type: Boolean, default: false }, // removed from code; kept because entries still reference it
    retiredAt: Date,
    syncedAt: Date,
    lastChange: lastChange,
  },
  { timestamps: true, minimize: false, collection: 'content_types' },
);
schema.plugin(toJSONPlugin);
export const ContentType = mongoose.model('ContentType', schema);

const versionSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, match: TYPE_KEY },
    version: { type: Number, required: true, min: 1 },
    definition: { type: mongoose.Schema.Types.Mixed, required: true },
    definitionHash: { type: String, required: true },
    changes: [mongoose.Schema.Types.Mixed],
    breaking: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: true, updatedAt: false }, minimize: false, collection: 'content_type_versions' },
);
versionSchema.index({ key: 1, version: 1 }, { unique: true });

// Append-only history: existing entries must stay readable against the exact schema they were saved with.
const blocked = () => { throw new Error('Content type versions are append-only'); };
versionSchema.pre('save', function guard() { if (!this.isNew) blocked(); });
versionSchema.pre(/^(update|delete|replace|findOneAnd)/, blocked);

versionSchema.plugin(toJSONPlugin);
export const ContentTypeVersion = mongoose.model('ContentTypeVersion', versionSchema);
