import { z } from 'zod';

const text = (max) => z.string().trim().max(max);

/** 7 to 20 characters: digits, +, spaces, hyphens and brackets, with at least one digit. */
const phone = z.string().trim().regex(/^(?=.*\d)[\d+ ()-]{7,20}$/, 'Enter a phone number of 7 to 20 characters (digits, +, spaces, - and brackets)');

/** Public contact form. `website` is the honeypot. */
export const submission = z.strictObject({
  name: text(100).min(1),
  email: z.email().max(200),
  phone,
  company: text(100).min(1),
  message: text(3000).min(1),
  consent: z.literal(true),
  website: z.string().optional(),
});
