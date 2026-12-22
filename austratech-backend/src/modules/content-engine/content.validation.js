import { z } from 'zod';
import { objectId } from '../../utils/schemas.js';
import { TYPE_KEY } from '../content-types/definition.schema.js';
import { STATUSES } from './workflow.js';

export const typeParams = z.object({ type: z.string().regex(TYPE_KEY, 'Invalid content type') });
export const entryParams = typeParams.extend({ id: objectId });
const versionNo = z.coerce.number().int().min(1);
export const revisionParams = entryParams.extend({ version: versionNo });

const fieldValues = z.record(z.string().max(60), z.unknown());
const summary = z.string().trim().max(200).optional();
const slug = z.string().trim().max(200).optional();

export const createBody = z.strictObject({ data: fieldValues, slug, summary });

/** `version` is the optimistic-lock token: the revision the editor was looking at. */
export const updateBody = z
  .strictObject({ version: z.number().int().min(1), data: fieldValues.optional(), slug, summary })
  .refine((b) => b.data !== undefined || b.slug !== undefined, 'Nothing to update');

// Approving or publishing must name the exact revision that was reviewed.
export const reviewedBody = z.strictObject({ version: z.number().int().min(1), note: z.string().trim().max(500).optional() });
/**
 * Publish date override (A2). Accepts an ISO datetime (with offset) or a plain date (UTC midnight).
 * Future dates are refused because scheduled publishing is deferred.
 */
export const MIN_PUBLISH_DATE = new Date('2000-01-01T00:00:00Z');
export const publishDate = z
  .union([z.iso.datetime({ offset: true }), z.iso.date()], 'Use an ISO date, e.g. 2026-10-27 or 2026-10-27T09:30:00Z')
  .transform((s) => new Date(s))
  .refine((d) => !Number.isNaN(d.getTime()) && d >= MIN_PUBLISH_DATE, 'Date is not valid')
  .refine((d) => d <= new Date(), 'The publish date cannot be in the future (scheduled publishing is not available)');
export const publishBody = reviewedBody.extend({ publishedAt: publishDate.optional() });
/** Correct the date of an entry that is already live. */
export const publishedAtBody = z.strictObject({ version: z.number().int().min(1).optional(), publishedAt: publishDate, note: z.string().trim().max(200).optional() });
// Express 5 leaves req.body undefined when no body is sent, so these default to {}.
const orEmpty = (schema) => z.preprocess((v) => v ?? {}, schema);
export const optionalVersionBody = orEmpty(z.strictObject({ version: z.number().int().min(1).optional(), note: z.string().trim().max(500).optional() }));
export const restoreBody = orEmpty(z.strictObject({ version: z.number().int().min(1).optional() }));

export const listQuery = z.looseObject({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(100).optional(),
  status: z.enum(STATUSES).optional(),
  live: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  sort: z.string().regex(/^-?[a-zA-Z][a-zA-Z0-9]{0,39}$/).optional(),
}).transform(({ page, limit, q, status, live, sort, ...rest }) => ({
  page, limit, q, status, live, sort,
  // filters arrive as flat keys: ?where.category=<id>&where.featured=true
  where: Object.fromEntries(Object.entries(rest).filter(([k, v]) => k.startsWith('where.') && typeof v === 'string').map(([k, v]) => [k.slice(6), v])),
}));

export const revisionListQuery = z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(20) });
export const diffQuery = z.object({ against: versionNo.optional() });
export const previewQuery = z.object({ token: z.string().min(20).max(2000).optional() });
