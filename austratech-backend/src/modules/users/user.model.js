import mongoose from 'mongoose';
import { toJSONPlugin } from '../../db/plugins/toJSON.js';

const userSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    passwordHash: { type: String, required: true, select: false },
    roles: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Role' }],
      validate: [(v) => v.length > 0, 'At least one role is required'],
    },
    // Accounts are deactivated, never deleted, so historical attribution survives.
    status: { type: String, enum: ['active', 'deactivated'], default: 'active', index: true },
    deactivatedAt: Date,

    mfa: {
      enabled: { type: Boolean, default: false },
      secretEnc: { type: String, select: false },
      pendingSecretEnc: { type: String, select: false },
      recoveryCodeHashes: { type: [String], select: false, default: undefined },
      lastUsedStep: { type: Number, default: 0 }, // blocks TOTP replay
    },

    failedLoginCount: { type: Number, default: 0 },
    lockUntil: Date,
    lastLoginAt: Date,
    passwordChangedAt: Date,
    tokenVersion: { type: Number, default: 0 }, // bump to invalidate all access tokens
  },
  { timestamps: true },
);

userSchema.methods.isLocked = function isLocked() {
  return !!this.lockUntil && this.lockUntil > new Date();
};

userSchema.plugin(toJSONPlugin, {
  private: ['passwordHash', 'mfa.secretEnc', 'mfa.pendingSecretEnc', 'mfa.recoveryCodeHashes', 'failedLoginCount', 'lockUntil'],
});
export const User = mongoose.model('User', userSchema);
