import { z } from 'zod';
import { CONTENT_ACTIONS, SYSTEM_PERMISSIONS } from './permissions.js';

const contentPermission = z.object({
  contentType: z.string().regex(/^(\*|[a-z][a-z0-9-]{1,48})$/, 'Use a content type key or *'),
  actions: z.array(z.enum(CONTENT_ACTIONS)).min(1).transform((a) => [...new Set(a)]),
});

const base = {
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).optional(),
  mfaRequired: z.boolean().optional(),
  ownContentOnly: z.boolean().optional(),
  contentPermissions: z.array(contentPermission).max(100).optional(),
  systemPermissions: z.array(z.enum(SYSTEM_PERMISSIONS)).transform((a) => [...new Set(a)]).optional(),
};

export const createRoleBody = z.object({ key: z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9_]{1,39}$/), ...base });
export const updateRoleBody = z.object(base).partial().refine((b) => Object.keys(b).length > 0, 'Nothing to update');
