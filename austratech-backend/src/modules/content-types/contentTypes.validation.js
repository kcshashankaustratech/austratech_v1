import { z } from 'zod';
import { TYPE_KEY } from './definition.schema.js';

export const keyParams = z.object({ key: z.string().regex(TYPE_KEY, 'Invalid content type key') });
export const versionParams = keyParams.extend({ version: z.coerce.number().int().min(1) });
