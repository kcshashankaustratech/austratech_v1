// Runs only when TEST_MONGODB_URI points at a disposable database (it is wiped).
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
const { contentTypeDefinitions: defs } = await import('../src/modules/content-types/definitions/index.js');
const { syncDefinitions, detectDrift } = await import('../src/modules/content-types/sync.service.js');
const { ContentType, ContentTypeVersion } = await import('../src/modules/content-types/contentType.model.js');
const { AuditLog } = await import('../src/modules/audit/audit.model.js');
const { defineContentType } = await import('../src/modules/content-types/define.js');

let server, base;
const tokens = {};

async function api(method, path, { token, body } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(base + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const user = async (email, roleKeyOrRole) => {
  const role = typeof roleKeyOrRole === 'string' ? await Role.findOne({ key: roleKeyOrRole }) : roleKeyOrRole;
  const u = await User.create({ email, name: email, roles: [role._id], passwordHash: 'x'.repeat(20) });
  return signAccessToken(u);
};

before(async () => {
  if (skip) return;
  await connectDB(URI);
  await mongoose.connection.dropDatabase();
  await ensureSystemRoles();
  tokens.root = await user('root@austratech.test', 'super_admin');
  tokens.editor = await user('editor@austratech.test', 'editor');
  const none = await Role.create({ key: 'no_access', name: 'No access', contentPermissions: [] });
  tokens.none = await user('none@austratech.test', none);
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
});
after(async () => {
  if (skip) return;
  server.close();
  await disconnectDB();
});

test('first sync creates every type at version 1 with an immutable snapshot', { skip }, async () => {
  const r = await syncDefinitions(defs);
  assert.equal(r.created.length, 7);
  const blog = await ContentType.findOne({ key: 'blog-post' });
  assert.equal(blog.version, 1);
  assert.equal(await ContentTypeVersion.countDocuments({ key: 'blog-post' }), 1);
  assert.ok(await AuditLog.exists({ action: 'content-type.created', targetId: 'blog-post' }));
});

test('sync is idempotent and drift detection is clean afterwards', { skip }, async () => {
  const r = await syncDefinitions(defs);
  assert.equal(r.unchanged.length, 7);
  assert.equal(r.created.length + r.updated.length, 0);
  assert.deepEqual(await detectDrift(defs), { drift: [], missingFromCode: [] });
});

test('snapshots cannot be modified or deleted', { skip }, async () => {
  await assert.rejects(() => ContentTypeVersion.updateOne({ key: 'blog-post' }, { $set: { breaking: true } }));
  await assert.rejects(() => ContentTypeVersion.deleteMany({ key: 'blog-post' }));
});

test('non-breaking change bumps the version; breaking change is blocked until allowed', { skip }, async () => {
  const partner = defs.find((d) => d.key === 'partner');
  const renamed = defineContentType({ ...structuredClone(partner), name: 'Partner organisation' });
  const next = defs.map((d) => (d.key === 'partner' ? renamed : d));
  const r = await syncDefinitions(next);
  assert.equal(r.updated[0].to, 2);
  assert.equal(r.updated[0].breaking, false);
  assert.equal((await ContentType.findOne({ key: 'partner' })).version, 2);
  assert.equal(await ContentTypeVersion.countDocuments({ key: 'partner' }), 2);

  const stripped = structuredClone(renamed);
  stripped.fields = stripped.fields.filter((f) => f.key !== 'websiteUrl');
  const breaking = next.map((d) => (d.key === 'partner' ? defineContentType(stripped) : d));
  await assert.rejects(() => syncDefinitions(breaking), (e) => e.statusCode === 409 && e.details.some((x) => x.path === 'partner.websiteUrl'));
  assert.equal((await ContentType.findOne({ key: 'partner' })).version, 2, 'nothing applied');
  assert.equal((await syncDefinitions(breaking, { dryRun: true })).updated[0].breaking, true);
  assert.equal((await syncDefinitions(breaking, { allowBreaking: true })).updated[0].to, 3);

  await syncDefinitions(defs, { allowBreaking: true }); // restore for later tests
});

test('types removed from code are retired and disabled, never deleted', { skip }, async () => {
  const r = await syncDefinitions(defs.filter((d) => d.key !== 'testimonial'));
  assert.deepEqual(r.retired, ['testimonial']);
  const t = await ContentType.findOne({ key: 'testimonial' });
  assert.equal(t.retired, true);
  assert.equal(t.enabled, false);
  const back = await syncDefinitions(defs);
  assert.deepEqual(back.restored, ['testimonial']);
  assert.equal((await ContentType.findOne({ key: 'testimonial' })).retired, false);
});

test('GET /admin/content-types lists types with the caller\'s permissions', { skip }, async () => {
  const root = await api('GET', '/admin/content-types', { token: tokens.root });
  assert.equal(root.status, 200);
  assert.equal(root.body.data.length, 7);
  const editor = await api('GET', '/admin/content-types', { token: tokens.editor });
  const blog = editor.body.data.find((t) => t.key === 'blog-post');
  assert.deepEqual([blog.permissions.edit, blog.permissions.publish], [true, false]);
  assert.equal(blog.publiclyAvailable, false, 'template not approved yet');
  assert.equal((await api('GET', '/admin/content-types', { token: tokens.none })).body.data.length, 0);
  assert.equal((await api('GET', '/admin/content-types')).status, 401);
});

test('GET /admin/content-types/:key returns the definition; unknown or hidden types are 404', { skip }, async () => {
  const ok = await api('GET', '/admin/content-types/blog-post', { token: tokens.editor });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.data.definition.fields.find((f) => f.key === 'title').maxLength, 100);
  assert.equal((await api('GET', '/admin/content-types/ghost', { token: tokens.root })).status, 404);
  assert.equal((await api('GET', '/admin/content-types/blog-post', { token: tokens.none })).status, 404);
  assert.equal((await api('GET', '/admin/content-types/Bad_Key', { token: tokens.root })).status, 422);
});

test('technical endpoints need content-types.manage', { skip }, async () => {
  for (const [m, p] of [['GET', '/field-types'], ['GET', '/blog-post/versions'], ['POST', '/blog-post/disable']]) {
    assert.equal((await api(m, `/admin/content-types${p}`, { token: tokens.editor })).status, 403, p);
  }
  const ft = await api('GET', '/admin/content-types/field-types', { token: tokens.root });
  assert.ok(ft.body.data.fieldTypes.some((f) => f.type === 'richtext'));
  const v = await api('GET', '/admin/content-types/partner/versions', { token: tokens.root });
  assert.ok(v.body.data.length >= 3 && v.body.data[0].version > v.body.data[1].version);
  const one = await api('GET', '/admin/content-types/partner/versions/1', { token: tokens.root });
  assert.equal(one.body.data.definition.key, 'partner');
  assert.equal((await api('GET', '/admin/content-types/partner/versions/99', { token: tokens.root })).status, 404);
});

test('disabling hides a type from staff, is audited, and can be reversed', { skip }, async () => {
  const off = await api('POST', '/admin/content-types/service/disable', { token: tokens.root });
  assert.equal(off.body.data.enabled, false);
  const editorList = await api('GET', '/admin/content-types', { token: tokens.editor });
  assert.ok(!editorList.body.data.some((t) => t.key === 'service'));
  assert.ok((await api('GET', '/admin/content-types', { token: tokens.root })).body.data.some((t) => t.key === 'service'), 'technical roles still see it');
  assert.ok(await AuditLog.exists({ action: 'content-type.disabled', targetId: 'service' }));
  assert.equal((await api('POST', '/admin/content-types/service/enable', { token: tokens.root })).body.data.enabled, true);
});

test('a sync never overwrites the enabled flag set in the admin', { skip }, async () => {
  await api('POST', '/admin/content-types/partner/disable', { token: tokens.root });
  await syncDefinitions(defs);
  assert.equal((await ContentType.findOne({ key: 'partner' })).enabled, false);
  await api('POST', '/admin/content-types/partner/enable', { token: tokens.root });
});

test('roles can only grant permissions on registered content types', { skip }, async () => {
  const bad = await api('POST', '/admin/roles', { token: tokens.root, body: { key: 'ghost_role', name: 'Ghost', contentPermissions: [{ contentType: 'ghost-type', actions: ['view'] }] } });
  assert.equal(bad.status, 422);
  const good = await api('POST', '/admin/roles', { token: tokens.root, body: { key: 'real_role', name: 'Real', contentPermissions: [{ contentType: 'service', actions: ['view'] }, { contentType: '*', actions: ['view'] }] } });
  assert.equal(good.status, 201);
});
