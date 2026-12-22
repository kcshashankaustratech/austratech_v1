import mongoose from 'mongoose';
import { toJSONPlugin } from '../../db/plugins/toJSON.js';

const schema = new mongoose.Schema(
  {
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    actorEmail: String, // snapshot so attribution survives any later change
    action: { type: String, required: true, index: true },
    outcome: { type: String, enum: ['success', 'failure'], default: 'success' },
    targetType: String,
    targetId: String,
    metadata: mongoose.Schema.Types.Mixed,
    ip: String,
    userAgent: String,
    requestId: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
schema.index({ createdAt: -1 });
schema.index({ actor: 1, createdAt: -1 });
schema.index({ targetType: 1, targetId: 1, createdAt: -1 });

// Append-only: block any modification or deletion through the model.
const blocked = () => { throw new Error('Audit logs are append-only'); };
schema.pre('save', function guard() { if (!this.isNew) blocked(); });
schema.pre(/^(update|delete|replace|findOneAnd)/, blocked);

schema.plugin(toJSONPlugin);
export const AuditLog = mongoose.model('AuditLog', schema);
