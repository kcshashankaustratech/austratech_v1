import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://localhost:27017/test';
process.env.JWT_ACCESS_SECRET = 'a'.repeat(32);
process.env.JWT_REFRESH_SECRET = 'b'.repeat(32);
process.env.PREVIEW_TOKEN_SECRET = 'c'.repeat(32);
process.env.MFA_ENCRYPTION_KEY = 'd'.repeat(32);

const { createApp } = await import('../src/app.js');
let server, base;

before(async () => {
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
});
after(() => server.close());

test('GET /health/live returns ok', async () => {
  const res = await fetch(`${base}/health/live`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: 'ok' });
  assert.ok(res.headers.get('x-request-id'));
});

test('GET /health/ready reports 503 when DB is not connected', async () => {
  const res = await fetch(`${base}/health/ready`);
  assert.equal(res.status, 503);
});

test('unknown route returns standard error envelope', async () => {
  const res = await fetch(`${base}/nope`);
  const body = await res.json();
  assert.equal(res.status, 404);
  assert.equal(body.error.code, 'NOT_FOUND');
  assert.ok(body.error.requestId);
});

test('malformed JSON returns 400', async () => {
  const res = await fetch(`${base}/health/live`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad',
  });
  assert.equal(res.status, 400);
});
