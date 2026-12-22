// Runs only when TEST_MONGODB_URI points at a disposable replica-set database (it is wiped).
import './helpers/env.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const URI = process.env.TEST_MONGODB_URI;
const skip = !URI && 'TEST_MONGODB_URI not set';
if (URI) process.env.MONGODB_URI = URI;
process.env.PUBLIC_ALLOW_UNAPPROVED_TEMPLATES = 'true';

const { createApp } = await import('../src/app.js');
const { connectDB, disconnectDB } = await import('../src/db/connection.js');
const mongoose = (await import('mongoose')).default;
const { ensureSystemRoles } = await import('../src/modules/roles/roles.seed.js');
const { Role } = await import('../src/modules/roles/role.model.js');
const { User } = await import('../src/modules/users/user.model.js');
const { signAccessToken } = await import('../src/modules/auth/token.service.js');
const { contentTypeDefinitions } = await import('../src/modules/content-types/definitions/index.js');
const { syncDefinitions } = await import('../src/modules/content-types/sync.service.js');
const { invalidate } = await import('../src/modules/content-types/registry.service.js');
const { ContentEntry } = await import('../src/modules/content-engine/contentEntry.model.js');
const { AuditLog } = await import('../src/modules/audit/audit.model.js');
const { Comment } = await import('../src/modules/comments/comments.model.js');
const { Setting } = await import('../src/modules/settings/settings.routes.js');
const migration = await import('../migrations/20261216000000-comments.js');

let server, base, admin, editor, postId;
async function api(method, path, { token, body } = {}) {
  const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, text, body: text ? JSON.parse(text) : null };
}
const send = (patch) => api('POST', '/public/comments', { body: { postSlug: 'hello', name: 'Ann', email: 'ann@example.com', comment: 'Nice post', consent: true, ...patch } });
const publicList = () => api('GET', '/public/comments?postSlug=hello');
const moderate = (id, status) => api('PATCH', `/admin/comments/${id}`, { token: admin, body: { status } });
const latest = () => Comment.findOne().sort({ createdAt: -1, _id: -1 }).lean();
const mkUser = async (email, key) => signAccessToken(await User.create({ email, name: key, roles: [(await Role.findOne({ key }))._id], passwordHash: 'x'.repeat(20) }));

before(async () => {
  if (skip) return;
  await connectDB(URI);
  await mongoose.connection.dropDatabase();
  invalidate();
  await ensureSystemRoles();
  await syncDefinitions(contentTypeDefinitions);
  await migration.up(mongoose.connection.db);
  admin = await mkUser('admin@austratech.test', 'admin');
  editor = await mkUser('editor@austratech.test', 'editor');
  postId = (await ContentEntry.collection.insertOne({
    type: 'blog-post', slug: 'hello', status: 'published', data: { title: 'Hello' }, publishedAt: new Date(),
    live: { slug: 'hello', data: { title: 'Hello' }, publishedAt: new Date() },
  })).insertedId;
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
});
after(async () => { if (skip) return; server.close(); await disconnectDB(); });

test('a new comment is pending and hidden; a honeypot hit stores nothing', { skip }, async () => {
  const ok = await send();
  assert.equal(ok.status, 201);
  const bot = await send({ website: 'http://spam.example' });
  assert.deepEqual([bot.status, bot.body], [ok.status, ok.body]);
  assert.equal(await Comment.countDocuments(), 1);
  const doc = await latest();
  assert.equal(doc.status, 'pending');
  assert.ok(doc.consentAt && doc.ipHash);
  assert.deepEqual((await publicList()).body.data, []);
  assert.equal((await send({ postSlug: 'missing' })).status, 404);
  assert.equal((await send({ comment: '<b>x</b>' })).status, 422);
});

test('moderation needs comments.manage, records the moderator and is audited', { skip }, async () => {
  const { _id } = await latest();
  assert.equal((await api('GET', '/admin/comments')).status, 401);
  assert.equal((await api('GET', '/admin/comments', { token: editor })).status, 403);
  assert.equal((await api('GET', '/admin/comments/summary', { token: admin })).body.data.pending, 1);
  const list = await api('GET', `/admin/comments?status=pending&post=${postId}&q=nice`, { token: admin });
  assert.equal(list.body.meta.total, 1, list.text);
  assert.equal(list.body.data[0].post.title, 'Hello');
  assert.ok(!list.text.includes('ipHash'));

  assert.equal((await moderate(_id, 'approved')).status, 200);
  const doc = await latest();
  assert.ok(doc.moderatedBy && doc.moderatedAt);
  const log = await AuditLog.findOne({ action: 'comment.approved' }).lean();
  assert.equal(log.targetId, String(_id));
  assert.ok(!JSON.stringify(log.metadata).includes('ann@'));
});

test('the public list shows approved comments without the email, and the blog list counts them', { skip }, async () => {
  const r = await publicList();
  assert.equal(r.body.meta.total, 1);
  assert.deepEqual(Object.keys(r.body.data[0]).sort(), ['body', 'createdAt', 'id', 'name']);
  assert.ok(!r.text.includes('ann@'));
  assert.equal((await api('GET', '/public/content/blog-post')).body.data[0].commentCount, 1);
});

test('spam gets a 30-day deletion date that is cleared when the comment is restored', { skip }, async () => {
  const { _id } = await latest();
  await moderate(_id, 'spam');
  const first = (await latest()).purgeAt;
  assert.ok(Math.abs(first - Date.now() - 30 * 86_400_000) < 60_000);
  await moderate(_id, 'spam');
  assert.equal((await latest()).purgeAt.getTime(), first.getTime());
  await moderate(_id, 'approved');
  assert.equal((await latest()).purgeAt, undefined);
});

test('comments of an unpublished post are hidden', { skip }, async () => {
  const { live } = await ContentEntry.findById(postId).lean();
  await ContentEntry.collection.updateOne({ _id: postId }, { $set: { live: null } });
  assert.equal((await publicList()).status, 404);
  assert.equal((await send()).status, 404);
  await ContentEntry.collection.updateOne({ _id: postId }, { $set: { live } });
});

test('auto-approve publishes immediately when switched on, and the flag stays private', { skip }, async () => {
  await Setting.findByIdAndUpdate('site', { value: { commentsAutoApprove: true } }, { upsert: true });
  await send({ email: 'bo@example.com', name: 'Bo' });
  assert.equal((await latest()).status, 'approved');
  assert.ok(!(await api('GET', '/public/settings')).text.includes('commentsAutoApprove'));
});

test('single delete and erasure by email', { skip }, async () => {
  assert.equal((await api('DELETE', `/admin/comments/${(await latest())._id}`, { token: admin })).status, 204);
  await send({ email: 'ANN@example.com' });
  const r = await api('POST', '/admin/comments/erase', { token: admin, body: { email: 'ann@example.com' } });
  assert.equal(r.body.data.deleted, 2);
  assert.equal(await Comment.countDocuments(), 0);
  assert.equal((await AuditLog.findOne({ action: 'comment.erased' }).lean()).metadata.count, 2);
});

test('the migration adds the permission to an existing Admin role', { skip }, async () => {
  await Role.updateOne({ key: 'admin' }, { $pull: { systemPermissions: 'comments.manage' } });
  await migration.up(mongoose.connection.db);
  assert.ok((await Role.findOne({ key: 'admin' })).systemPermissions.includes('comments.manage'));
});
