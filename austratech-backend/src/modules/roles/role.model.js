import mongoose from 'mongoose';
import { toJSONPlugin } from '../../db/plugins/toJSON.js';
import { CONTENT_ACTIONS, SYSTEM_PERMISSIONS } from './permissions.js';

const contentPermissionSchema = new mongoose.Schema(
  {
    // '*' = every content type, otherwise a content-type key (validated against the content-type registry by roles.service)
    contentType: { type: String, required: true, match: /^(\*|[a-z][a-z0-9-]{1,48})$/ },
    actions: [{ type: String, enum: CONTENT_ACTIONS }],
  },
  { _id: false },
);

const roleSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, lowercase: true, trim: true, match: /^[a-z][a-z0-9_]{1,39}$/ },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    description: { type: String, trim: true, maxlength: 300, default: '' },
    isSystem: { type: Boolean, default: false },
    superAdmin: { type: Boolean, default: false },
    mfaRequired: { type: Boolean, default: false },
    ownContentOnly: { type: Boolean, default: false },
    contentPermissions: [contentPermissionSchema],
    systemPermissions: [{ type: String, enum: SYSTEM_PERMISSIONS }],
  },
  { timestamps: true },
);

roleSchema.plugin(toJSONPlugin);
export const Role = mongoose.model('Role', roleSchema);
