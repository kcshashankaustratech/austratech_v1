process.env.NODE_ENV = 'test';
process.env.MONGODB_URI ??= 'mongodb://localhost:27017/test';
process.env.JWT_ACCESS_SECRET = 'a'.repeat(32);
process.env.JWT_REFRESH_SECRET = 'b'.repeat(32);
process.env.PREVIEW_TOKEN_SECRET = 'c'.repeat(32);
process.env.MFA_ENCRYPTION_KEY = 'd'.repeat(32);
