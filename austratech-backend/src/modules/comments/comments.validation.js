import { z } from 'zod';
import { objectId, pagination } from '../../utils/schemas.js';

export const STATUSES = ['pending', 'approved', 'rejected', 'spam'];
export const MODERATION_STATUSES = ['approved', 'rejected', 'spam'];
export const MAX_LINKS = 2;

// Plain text only: anything that starts like a tag or an HTML comment is refused ("a < b" and "<3" are fine).
const HTML = /<[a-z!/?]/i;
// Counts link prefixes, not whole words, so links glued together with commas still count one each.
const LINK = /https?:\/\/(?:www\.)?|www\./gi;
export const countLinks = (s) => s.match(LINK)?.length ?? 0;

const postSlug = z.string().trim().max(80).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Invalid post slug');
const email = z.string().trim().toLowerCase().pipe(z.email().max(200));
const plain = (max) => z.string().trim().min(1).max(max).refine((s) => !HTML.test(s), 'HTML is not allowed');

/** Public comment form. `website` is the honeypot. */
export const submission = z.strictObject({
  postSlug,
  name: plain(100).transform((s) => s.replace(/\s+/g, ' ')).refine((s) => !countLinks(s), 'Links are not allowed in the name'),
  email,
  comment: plain(2000).refine((s) => countLinks(s) <= MAX_LINKS, `No more than ${MAX_LINKS} links are allowed`),
  consent: z.literal(true),
  website: z.string().optional(),
});

export const publicQuery = pagination.extend({ postSlug });
export const adminQuery = pagination.extend({
  status: z.enum(STATUSES).optional(),
  post: objectId.optional(),
  q: z.string().trim().max(100).optional(),
});
export const moderation = z.strictObject({ status: z.enum(MODERATION_STATUSES) });
export const erasure = z.strictObject({ email });
