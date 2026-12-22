// A2 end to end. Runs only when TEST_MONGODB_URI points at a disposable replica-set database (it is wiped).
import './helpers/env.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const URI = process.env.TEST_MONGODB_URI;
const skip = !URI && 'TEST_MONGODB_URI not set';
if (URI) process.env.MONGODB_URI = URI;

const { createApp } = await import('../src/app.js');
const { connectDB, disconnectDB } = await import('../src/db/connection.js');
const mongoose = (await import('mongoose')).default;
const { ensureSystemRoles } = await import('../src/modules/roles/roles.seed.js');
const { Role } = await import('../src/modules/roles/role.model.js');
const { User } = await import('../src/modules/users/user.model.js');
const { signAccessToken } = await import('../src/modules/auth/token.service.js');
const { defineContentType } = await import('../src/modules/content-types/define.js');
const { syncDefinitions } = await import('../src/modules/content-types/sync.service.js');
const { ensureTypeIndexes } = await import('../src/modules/content-engine/indexes.js');
const { ContentEntry, ContentEntryVersion } = await import('../src/modules/content-engine/contentEntry.model.js');
const { AuditLog } = await import('../src/modules/audit/audit.model.js');

const post = defineContentType({
  key: 'dated', name: 'Dated', pluralName: 'Dated', titleField: 'title',
  fields: [{ type: 'text', key: 'title', label: 'Title', required: true, maxLength: 100, public: true }],
  defaultSort: { field: 'publishedAt', direction: 'desc' },
});

let server, base;
const tokens = {};
async function api(method, path, { token, body } = {}) {
  const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const mkUser = async (email, role) => signAccessToken(await User.create({ email, name: email.split('@')[0], roles: [role._id], passwordHash: 'x'.repeat(20) }));
const D = '/admin/content/dated';
/** Creates an entry, submits and approves it; returns its id (version 1). */
async function approved(title = 'Old post') {
  const c = await api('POST', D, { token: tokens.editor, body: { data: { title } } });
  const id = c.body.data.id;
  await api('POST', `${D}/${id}/submit`, { token: tokens.editor, body: { version: 1 } });
  await api('POST', `${D}/${id}/approve`, { token: tokens.publisher, body: { version: 1 } });
  return id;
}

before(async () => {
  if (skip) return;
  await connectDB(URI);
  await mongoose.connection.dropDatabase();
  await ensureSystemRoles();
  await syncDefinitions([post]);
  await ContentEntry.init(); await ContentEntryVersion.init(); await ensureTypeIndexes([post]);
  const publisher = await Role.create({ key: 'publisher', name: 'Publisher', contentPermissions: [{ contentType: '*', actions: ['view', 'create', 'edit', 'delete', 'approve', 'publish'] }] });
  tokens.editor = await mkUser('editor@austratech.test', await Role.findOne({ key: 'editor' }));
  tokens.publisher = await mkUser('publisher@austratech.test', publisher);
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
});
after(async () => { if (skip) return; server.close(); await disconnectDB(); });

test('publish keeps the supplied original date on the entry and the live snapshot', { skip }, async () => {
  const id = await approved();
  const r = await api('POST', `${D}/${id}/publish`, { token: tokens.publisher, body: { version: 1, publishedAt: '2026-10-27' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(new Date(r.body.data.publishedAt).toISOString(), '2026-10-27T00:00:00.000Z');
  const doc = await ContentEntry.findById(id).lean();
  assert.equal(doc.publishedAt.toISOString(), '2026-10-27T00:00:00.000Z');
  assert.equal(doc.live.publishedAt.toISOString(), '2026-10-27T00:00:00.000Z');
  const log = await AuditLog.findOne({ action: 'content.published', targetId: doc._id }).lean();
  assert.equal(new Date(log.metadata.publishedAt).toISOString(), '2026-10-27T00:00:00.000Z');
});

test('publish without a date still stamps "now"', { skip }, async () => {
  const id = await approved('Fresh post');
  const before = Date.now();
  const r = await api('POST', `${D}/${id}/publish`, { token: tokens.publisher, body: { version: 1 } });
  assert.equal(r.status, 200);
  assert.ok(new Date(r.body.data.publishedAt).getTime() >= before - 1000);
});

test('future dates are rejected and nothing is published', { skip }, async () => {
  const id = await approved('Future post');
  const r = await api('POST', `${D}/${id}/publish`, { token: tokens.publisher, body: { version: 1, publishedAt: new Date(Date.now() + 86400000).toISOString() } });
  assert.equal(r.status, 422);
  assert.ok(r.body.error.details.some((d) => d.path === 'publishedAt'));
  assert.equal((await ContentEntry.findById(id).lean()).live, null);
});

test('a user without publish permission cannot set the date', { skip }, async () => {
  const id = await approved('Guarded post');
  const r = await api('POST', `${D}/${id}/publish`, { token: tokens.editor, body: { version: 1, publishedAt: '2026-10-27' } });
  assert.equal(r.status, 403);
  const fix = await api('POST', `${D}/${id}/published-at`, { token: tokens.editor, body: { publishedAt: '2026-10-27' } });
  assert.equal(fix.status, 403);
});

test('the date of a published entry can be corrected, audited, and drives sorting', { skip }, async () => {
  const older = await approved('Older');
  const newer = await approved('Newer');
  await api('POST', `${D}/${older}/publish`, { token: tokens.publisher, body: { version: 1, publishedAt: '2026-01-05' } });
  await api('POST', `${D}/${newer}/publish`, { token: tokens.publisher, body: { version: 1, publishedAt: '2026-03-05' } });

  const fix = await api('POST', `${D}/${older}/published-at`, { token: tokens.publisher, body: { publishedAt: '2026-06-01', note: 'Matches the old blog' } });
  assert.equal(fix.status, 200, JSON.stringify(fix.body));
  const doc = await ContentEntry.findById(older).lean();
  assert.equal(doc.publishedAt.toISOString(), '2026-06-01T00:00:00.000Z');
  assert.equal(doc.live.publishedAt.toISOString(), '2026-06-01T00:00:00.000Z');
  assert.equal(doc.version, 1, 'the working copy is untouched');

  const log = await AuditLog.findOne({ action: 'content.publish-date.changed', targetId: doc._id }).lean();
  assert.equal(new Date(log.metadata.from).toISOString(), '2026-01-05T00:00:00.000Z');
  assert.equal(new Date(log.metadata.to).toISOString(), '2026-06-01T00:00:00.000Z');

  const list = await api('GET', `${D}?sort=-publishedAt&status=published`, { token: tokens.publisher });
  const titles = list.body.data.map((e) => e.data.title);
  assert.ok(titles.indexOf('Older') < titles.indexOf('Newer'), 'sorted by the corrected date');

  const future = await api('POST', `${D}/${older}/published-at`, { token: tokens.publisher, body: { publishedAt: '2999-01-01' } });
  assert.equal(future.status, 422);
  const unpublished = await approved('Never published');
  assert.equal((await api('POST', `${D}/${unpublished}/published-at`, { token: tokens.publisher, body: { publishedAt: '2026-01-01' } })).status, 409);
});
