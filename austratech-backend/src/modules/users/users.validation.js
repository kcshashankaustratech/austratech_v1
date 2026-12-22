import { z } from 'zod';
import { objectId, pagination } from '../../utils/schemas.js';
import { passwordSchema } from '../auth/password.js';

const email = z.string().trim().toLowerCase().email().max(254);

export const listQuery = pagination.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(['active', 'deactivated']).optional(),
  role: objectId.optional(),
});

export const createUserBody = z.object({
  email,
  name: z.string().trim().min(2).max(120),
  roleIds: z.array(objectId).min(1).max(5),
  password: passwordSchema,
});

export const setPasswordBody = z.object({ password: passwordSchema });

export const updateUserBody = z
  .object({ name: z.string().trim().min(2).max(120), roleIds: z.array(objectId).min(1).max(5) })
  .partial()
  .refine((b) => Object.keys(b).length > 0, 'Nothing to update');
