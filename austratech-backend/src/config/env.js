import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:3000,http://localhost:3001')
    .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean)),

  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  PREVIEW_TOKEN_SECRET: z.string().min(32),
  JWT_ACCESS_TTL: z.string().default('15m'),
  JWT_REFRESH_TTL: z.string().default('7d'),
  PREVIEW_TOKEN_TTL_MIN: z.coerce.number().int().positive().default(30),

  MFA_ENCRYPTION_KEY: z.string().min(32),
  MFA_ISSUER: z.string().default('Austratech CMS'),
  ADMIN_APP_URL: z.string().url().default('http://localhost:3001'),
  EMAIL_FROM: z.string().default('Austratech CMS <no-reply@localhost>'),
  COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  COOKIE_DOMAIN: z.string().optional().or(z.literal('').transform(() => undefined)),
  LOCKOUT_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  LOCKOUT_MINUTES: z.coerce.number().int().positive().default(15),

  BUSINESS_TIMEZONE: z.string().default('UTC'),

  PUBLIC_SITE_URL: z.string().url().optional().or(z.literal('').transform(() => undefined)),
  REVALIDATE_URL: z.string().url().optional().or(z.literal('').transform(() => undefined)),
  REVALIDATE_SECRET: z.string().optional().or(z.literal('').transform(() => undefined)),

  MEDIA_DRIVER: z.enum(['local', 's3']).default('local'),
  MEDIA_LOCAL_DIR: z.string().default('uploads'),
  MEDIA_PUBLIC_URL: z.string().url().default('http://localhost:4000/uploads'),
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().default('ap-south-1'),
  S3_ENDPOINT: z.string().url().optional().or(z.literal('').transform(() => undefined)),

  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(15 * 60 * 1000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
  console.error(`Invalid environment configuration:\n${lines.join('\n')}`);
  process.exit(1);
}

if (parsed.data.MEDIA_DRIVER === 's3' && !parsed.data.S3_BUCKET) {
  console.error('Invalid environment configuration:\n  - S3_BUCKET: required when MEDIA_DRIVER=s3');
  process.exit(1);
}

export const env = parsed.data;
