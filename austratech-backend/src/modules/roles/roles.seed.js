import { Role } from './role.model.js';
import { CONTENT_ACTIONS, SYSTEM_PERMISSIONS } from './permissions.js';

const ALL = CONTENT_ACTIONS;

/** Default roles from requirements section 6 (adjustable by Super Admin except super_admin). */
export const SYSTEM_ROLES = [
  {
    key: 'super_admin', name: 'Super Admin', isSystem: true, superAdmin: true, mfaRequired: true,
    description: 'Full system access including users, roles, content types, settings and audit logs.',
    contentPermissions: [{ contentType: '*', actions: ALL }],
    systemPermissions: SYSTEM_PERMISSIONS,
  },
  {
    key: 'admin', name: 'Admin', isSystem: true, mfaRequired: true,
    description: 'Manages content, media, enquiries and publishing.',
    contentPermissions: [{ contentType: '*', actions: ALL }],
    systemPermissions: ['media.manage', 'taxonomy.manage', 'menus.manage', 'settings.manage', 'seo.manage', 'enquiries.manage', 'comments.manage', 'audit.view'],
  },
  {
    key: 'editor', name: 'Editor', isSystem: true,
    description: 'Creates and edits content and submits it for approval. Cannot publish unless granted.',
    contentPermissions: [{ contentType: '*', actions: ['view', 'create', 'edit'] }],
    systemPermissions: ['media.manage', 'taxonomy.manage'],
  },
  {
    key: 'author', name: 'Author', isSystem: true, ownContentOnly: true,
    description: 'Creates and edits their own drafts only.',
    contentPermissions: [{ contentType: '*', actions: ['view', 'create', 'edit'] }],
    systemPermissions: [],
  },
];

/** Idempotent. super_admin is always enforced; other roles are only created if missing. */
export async function ensureSystemRoles() {
  for (const def of SYSTEM_ROLES) {
    if (def.superAdmin) await Role.findOneAndUpdate({ key: def.key }, { $set: def }, { upsert: true });
    else await Role.updateOne({ key: def.key }, { $setOnInsert: def }, { upsert: true });
  }
}
