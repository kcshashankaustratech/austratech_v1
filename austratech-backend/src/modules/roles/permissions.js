export const CONTENT_ACTIONS = ['view', 'create', 'edit', 'delete', 'approve', 'publish'];

/** Non-content capabilities. Content access is governed by per-type content permissions. */
export const SYSTEM_PERMISSIONS = [
  'users.manage',
  'roles.manage',
  'content-types.manage',
  'media.manage',
  'taxonomy.manage',
  'menus.manage',
  'settings.manage',
  'seo.manage',
  'enquiries.manage',
  'comments.manage',
  'audit.view',
];

export const ANY_TYPE = '*';

/**
 * Resolved permissions for one signed-in user (merged across their roles).
 * Server-side source of truth: always built from the database, never from the client.
 */
export class AccessContext {
  constructor(roles = []) {
    this.roles = roles;
    this.superAdmin = roles.some((r) => r.superAdmin);
  }

  hasSystem(permission) {
    return this.superAdmin || this.roles.some((r) => r.systemPermissions?.includes(permission));
  }

  /**
   * @returns {{allowed: boolean, ownOnly: boolean}} ownOnly = the user may only act on
   * entries they authored (Author role). The content engine enforces it in queries.
   */
  content(type, action) {
    if (this.superAdmin) return { allowed: true, ownOnly: false };
    let allowed = false;
    let ownOnly = true;
    for (const role of this.roles) {
      const grants = (role.contentPermissions ?? []).some(
        (p) => (p.contentType === ANY_TYPE || p.contentType === type) && p.actions.includes(action),
      );
      if (!grants) continue;
      allowed = true;
      if (!role.ownContentOnly) ownOnly = false;
    }
    return { allowed, ownOnly: allowed && ownOnly };
  }

  can(type, action) {
    return this.content(type, action).allowed;
  }

  get mfaRequired() {
    return this.roles.some((r) => r.mfaRequired);
  }

  /** Serializable summary for GET /permissions. */
  toJSON() {
    return {
      superAdmin: this.superAdmin,
      mfaRequired: this.mfaRequired,
      system: this.superAdmin ? SYSTEM_PERMISSIONS : SYSTEM_PERMISSIONS.filter((p) => this.hasSystem(p)),
      content: this.superAdmin
        ? [{ contentType: ANY_TYPE, actions: CONTENT_ACTIONS, ownOnly: false }]
        : this.roles.flatMap((r) =>
            (r.contentPermissions ?? []).map((p) => ({
              contentType: p.contentType,
              actions: p.actions,
              ownOnly: !!r.ownContentOnly,
            })),
          ),
    };
  }
}
