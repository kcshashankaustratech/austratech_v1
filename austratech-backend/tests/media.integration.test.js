// Runs only when TEST_MONGODB_URI points at a disposable replica-set database (it is wiped).
import './helpers/env.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const URI = process.env.TEST_MONGODB_URI;
const skip = !URI && 'TEST_MONGODB_URI not set';
if (URI) process.env.MONGODB_URI = URI;
process.env.MEDIA_LOCAL_DIR = await mkdtemp(path.join(tmpdir(), 'media-'));

const { createApp } = await import('../src/app.js');
const { connectDB, disconnectDB } = await import('../src/db/connection.js');
const mongoose = (await import('mongoose')).default;
const sharp = (await import('sharp')).default;
const { ensureSystemRoles } = await import('../src/modules/roles/roles.seed.js');
const { Role } = await import('../src/modules/roles/role.model.js');
const { User } = await import('../src/modules/users/user.model.js');
const { signAccessToken } = await import('../src/modules/auth/token.service.js');
const { ContentEntry } = await import('../src/modules/content-engine/contentEntry.model.js');

let server, base, token;
const call = async (method, url, body) => {
  const json = body && !(body instanceof FormData);
  const res = await fetch(base + url, { method, body: json ? JSON.stringify(body) : body, headers: { authorization: `Bearer ${token}`, ...(json && { 'content-type': 'application/json' }) } });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
};
const form = (buffer, name, extra = {}) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(extra)) f.append(k, v);
  f.append('file', new Blob([buffer]), name);
  return f;
};
const png = (width, height) => sharp({ create: { width, height, channels: 3, background: '#f50' } }).png().toBuffer();

before(async () => {
  if (skip) return;
  await connectDB();
  await mongoose.connection.db.dropDatabase();
  await ensureSystemRoles();
  const role = await Role.findOne({ superAdmin: true });
  const user = await User.create({ name: 'Root', email: 'root@example.com', passwordHash: 'x', roles: [role._id] });
  token = signAccessToken(user);
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}/api/v1/admin/media`;
});
after(async () => {
  server?.close();
  if (!skip) await disconnectDB();
  await rm(process.env.MEDIA_LOCAL_DIR, { recursive: true, force: true });
});

test('media: validate, upload, protect in-use files, delete', { skip }, async () => {
  const image = await png(1600, 900);
  assert.equal((await call('POST', '', form(Buffer.from('<svg/>'), 'x.png', { alt: 'x' }))).status, 422);
  assert.equal((await call('POST', '', form(image, 'a.png'))).status, 422, 'alt required');

  const up = await call('POST', '', form(image, 'hero.png', { alt: 'Hero' }));
  assert.equal(up.status, 201, JSON.stringify(up.body));
  const { id, width, variants } = up.body.data;
  assert.equal(width, 1600);
  assert.deepEqual(variants.map((v) => v.width), [480, 960]);
  assert.equal((await call('GET', '?q=hero&kind=image')).body.meta.total, 1);
  assert.equal((await call('PATCH', `/${id}`, { alt: '' })).status, 422);

  await ContentEntry.collection.insertOne({ type: 'x', status: 'draft', refIds: [new mongoose.Types.ObjectId(id)] });
  assert.equal((await call('DELETE', `/${id}`)).status, 409);
  assert.equal((await call('PUT', `/${id}/file`, form(await png(900, 900), 'b.png'))).status, 409);
  assert.equal((await call('PUT', `/${id}/file`, form(await png(1920, 1080), 'c.png'))).status, 200);

  await ContentEntry.collection.deleteMany({});
  assert.equal((await call('DELETE', `/${id}`)).status, 204);
  assert.equal((await call('GET', `/${id}`)).status, 404);
});
