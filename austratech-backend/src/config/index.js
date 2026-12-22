import { env } from './env.js';

export const config = Object.freeze({
  env: env.NODE_ENV,
  isProd: env.NODE_ENV === 'production',
  isTest: env.NODE_ENV === 'test',
  port: env.PORT,
  logLevel: env.LOG_LEVEL,
  apiPrefix: '/api/v1',
  timezone: env.BUSINESS_TIMEZONE,
  db: { uri: env.MONGODB_URI },
  cors: { origins: env.CORS_ORIGINS },
  jwt: {
    accessSecret: env.JWT_ACCESS_SECRET,
    refreshSecret: env.JWT_REFRESH_SECRET,
    accessTtl: env.JWT_ACCESS_TTL,
    refreshTtl: env.JWT_REFRESH_TTL,
  },
  mfa: { encryptionKey: env.MFA_ENCRYPTION_KEY, issuer: env.MFA_ISSUER },
  adminAppUrl: env.ADMIN_APP_URL,
  publicSiteUrl: env.PUBLIC_SITE_URL,
  emailFrom: env.EMAIL_FROM,
  cookie: { sameSite: env.COOKIE_SAMESITE, domain: env.COOKIE_DOMAIN, secure: env.NODE_ENV === 'production' },
  lockout: { maxAttempts: env.LOCKOUT_MAX_ATTEMPTS, minutes: env.LOCKOUT_MINUTES },
  preview: { secret: env.PREVIEW_TOKEN_SECRET, ttlMinutes: env.PREVIEW_TOKEN_TTL_MIN },
  revalidate: { url: env.REVALIDATE_URL, secret: env.REVALIDATE_SECRET },
  media: {
    driver: env.MEDIA_DRIVER,
    localDir: env.MEDIA_LOCAL_DIR,
    publicUrl: env.MEDIA_PUBLIC_URL.replace(/\/$/, ''),
    s3: { bucket: env.S3_BUCKET, region: env.S3_REGION, endpoint: env.S3_ENDPOINT },
  },
  rateLimit: {
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    max: env.RATE_LIMIT_MAX,
    authMax: env.AUTH_RATE_LIMIT_MAX,
  },
});
