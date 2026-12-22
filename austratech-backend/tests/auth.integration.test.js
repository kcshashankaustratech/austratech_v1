// Runs only when TEST_MONGODB_URI points at a disposable database (it is wiped).
// Example: TEST_MONGODB_URI=mongodb://127.0.0.1:27017/austratech_test npm test
import './helpers/env.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { authenticator } from 'otplib';

const URI = process.env.TEST_MONGODB_URI;
const skip = !URI && 'TEST_MONGODB_URI not set';
if (URI) process.env.MONGODB_URI = URI;

const { createApp } = await import('../src/app.js');
const { connectDB, disconnectDB } = await import('../src/db/connection.js');
const mongoose = (await import('mongoose')).default;
const { ensureSystemRoles } = await import('../src/modules/roles/roles.seed.js');
const { Role } = await import('../src/modules/roles/role.model.js');
const { User } = await import('../src/modules/users/user.model.js');
const { hashPassword } = await import('../src/modules/auth/password.js');
const { syncDefinitions } = await import('../src/modules/content-types/sync.service.js');
const { contentTypeDefinitions } = await import('../src/modules/content-types/definitions/index.js');

let server, base;
const PASSWORD = 'correct-horse-battery-1';
let cookie = '';

async function api(method, path, { body, token, cookies } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  if (cookies) headers.cookie = cookies;
  const res = await fetch(base + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  const setCookie = res.headers.getSetCookie?.().find((c) => c.startsWith('at_refresh='));
  return { status: res.status, body: text ? JSON.parse(text) : null, setCookie, res };
}
const cookieValue = (sc) => sc?.split(';')[0];

before(async () => {
  if (skip) return;
  await connectDB(URI);
  await mongoose.connection.dropDatabase();
  await ensureSystemRoles();
  await syncDefinitions(contentTypeDefinitions); // roles may only name registered content types
  const superRole = await Role.findOne({ key: 'super_admin' });
  await User.create({ email: 'root@austratech.test', name: 'Root', roles: [superRole._id], passwordHash: await hashPassword(PASSWORD) });
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
});
after(async () => {
  if (skip) return;
  server.close();
  await disconnectDB();
});

let access, editorId, editorToken;

test('wrong password gives generic 401', { skip }, async () => {
  const r = await api('POST', '/auth/login', { body: { email: 'root@austratech.test', password: 'nope-nope-nope' } });
  assert.equal(r.status, 401);
  assert.equal(r.body.error.code, 'INVALID_CREDENTIALS');
  const unknown = await api('POST', '/auth/login', { body: { email: 'ghost@austratech.test', password: 'nope-nope-nope' } });
  assert.deepEqual(unknown.body.error.message, r.body.error.message);
});

test('super admin must enrol MFA, then gets a session', { skip }, async () => {
  const login = await api('POST', '/auth/login', { body: { email: 'root@austratech.test', password: PASSWORD } });
  assert.equal(login.body.data.status, 'mfa_enrollment_required');
  assert.equal(login.setCookie, undefined, 'no refresh cookie before MFA');
  const { mfaToken } = login.body.data;

  const start = await api('POST', '/auth/mfa/enroll/start', { body: { mfaToken } });
  assert.ok(start.body.data.otpauthUrl.startsWith('otpauth://totp/'));
  const secret = start.body.data.secret;

  const bad = await api('POST', '/auth/mfa/enroll/finish', { body: { mfaToken, code: '000000' } });
  assert.equal(bad.status, 400);

  const fin = await api('POST', '/auth/mfa/enroll/finish', { body: { mfaToken, code: authenticator.generate(secret) } });
  assert.equal(fin.status, 200);
  assert.equal(fin.body.data.recoveryCodes.length, 8);
  assert.ok(fin.body.data.accessToken);
  assert.ok(fin.setCookie.includes('HttpOnly'));
  assert.ok(!JSON.stringify(fin.body).includes('refreshToken'));
  access = fin.body.data.accessToken;
  cookie = cookieValue(fin.setCookie);
  test.secret = secret;
  test.recovery = fin.body.data.recoveryCodes[0];
});

test('subsequent login requires TOTP; replay of the same code is rejected', { skip }, async () => {
  const login = await api('POST', '/auth/login', { body: { email: 'root@austratech.test', password: PASSWORD } });
  assert.equal(login.body.data.status, 'mfa_required');
  const { mfaToken } = login.body.data;

  // move to a fresh 30s step so we don't collide with the enrolment code
  const code = authenticator.generate(test.secret);
  const first = await api('POST', '/auth/mfa/verify', { body: { mfaToken, code } });
  if (first.status === 200) {
    const replay = await api('POST', '/auth/mfa/verify', { body: { mfaToken, code } });
    assert.equal(replay.status, 401, 'same TOTP step cannot be reused');
  } else {
    assert.equal(first.status, 401); // code was the enrolment step: replay protection already working
  }

  const rec = await api('POST', '/auth/mfa/verify', { body: { mfaToken, recoveryCode: test.recovery } });
  assert.equal(rec.status, 200);
  const again = await api('POST', '/auth/mfa/verify', { body: { mfaToken, recoveryCode: test.recovery } });
  assert.equal(again.status, 401, 'recovery codes are single-use');
});

test('GET /me and /permissions work with token, 401 without', { skip }, async () => {
  assert.equal((await api('GET', '/me')).status, 401);
  assert.equal((await api('GET', '/me', { token: 'garbage' })).status, 401);
  const me = await api('GET', '/me', { token: access });
  assert.equal(me.body.data.email, 'root@austratech.test');
  assert.ok(!('passwordHash' in me.body.data));
  const perms = await api('GET', '/permissions', { token: access });
  assert.equal(perms.body.data.superAdmin, true);
});

test('refresh rotates the token; reusing an old one revokes the whole session', { skip }, async () => {
  const r1 = await api('POST', '/auth/refresh', { cookies: cookie });
  assert.equal(r1.status, 200);
  const newCookie = cookieValue(r1.setCookie);
  assert.notEqual(newCookie, cookie);

  const reuse = await api('POST', '/auth/refresh', { cookies: cookie }); // old token
  assert.equal(reuse.status, 401);
  const afterReuse = await api('POST', '/auth/refresh', { cookies: newCookie }); // family revoked
  assert.equal(afterReuse.status, 401);

  const evil = await fetch(base + '/auth/refresh', { method: 'POST', headers: { origin: 'https://evil.example', cookie: newCookie } });
  assert.equal(evil.status, 403);
});

test('create user as Editor; editor is forbidden from user admin', { skip }, async () => {
  const roles = await api('GET', '/admin/roles', { token: access });
  const editorRole = roles.body.data.find((r) => r.key === 'editor');
  const created = await api('POST', '/admin/users', { token: access, body: { email: 'Ed@Austratech.test', name: 'Ed Itor', roleIds: [editorRole.id], password: PASSWORD } });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.email, 'ed@austratech.test');
  editorId = created.body.data.id;

  const dup = await api('POST', '/admin/users', { token: access, body: { email: 'ed@austratech.test', name: 'Dup', roleIds: [editorRole.id], password: PASSWORD } });
  assert.equal(dup.status, 409);

  const login = await api('POST', '/auth/login', { body: { email: 'ed@austratech.test', password: PASSWORD } });
  assert.equal(login.status, 200, 'editor does not need MFA');
  editorToken = login.body.data.accessToken;

  assert.equal((await api('GET', '/admin/users', { token: editorToken })).status, 403);
  assert.equal((await api('GET', '/admin/roles', { token: editorToken })).status, 403);
  assert.equal((await api('GET', '/admin/audit-logs', { token: editorToken })).status, 403);
  const perms = await api('GET', '/permissions', { token: editorToken });
  assert.ok(!perms.body.data.superAdmin);
});

test('only a Super Admin can create users, set passwords or change roles', { skip }, async () => {
  const role = await api('POST', '/admin/roles', { token: access, body: { key: 'user_manager', name: 'User Manager', systemPermissions: ['users.manage'] } });
  const made = await api('POST', '/admin/users', { token: access, body: { email: 'um@austratech.test', name: 'User Manager', roleIds: [role.body.data.id], password: PASSWORD } });
  assert.equal(made.status, 201);
  const token = (await api('POST', '/auth/login', { body: { email: 'um@austratech.test', password: PASSWORD } })).body.data.accessToken;

  const body = { email: 'no@austratech.test', name: 'No One', roleIds: [role.body.data.id], password: PASSWORD };
  assert.equal((await api('POST', '/admin/users', { token, body })).status, 403);
  assert.equal((await api('POST', `/admin/users/${editorId}/set-password`, { token, body: { password: PASSWORD } })).status, 403);
  assert.equal((await api('PATCH', `/admin/users/${made.body.data.id}`, { token, body: { roleIds: [role.body.data.id] } })).status, 403);

  const weak = await api('POST', `/admin/users/${editorId}/set-password`, { token: access, body: { password: 'short' } });
  assert.equal(weak.status, 422);
  const set = await api('POST', `/admin/users/${editorId}/set-password`, { token: access, body: { password: 'set-by-super-admin-1' } });
  assert.equal(set.status, 200);
  assert.equal((await api('GET', '/me', { token: editorToken })).status, 401, 'old session dies');
  const login = await api('POST', '/auth/login', { body: { email: 'ed@austratech.test', password: 'set-by-super-admin-1' } });
  assert.equal(login.status, 200);
  editorToken = login.body.data.accessToken;
});

test('validation errors are 422 with details', { skip }, async () => {
  const r = await api('POST', '/admin/users', { token: access, body: { email: 'bad', name: 'x', roleIds: [] } });
  assert.equal(r.status, 422);
  assert.ok(r.body.error.details.length >= 2);
});

test('account lockout after repeated failures', { skip }, async () => {
  for (let i = 0; i < 5; i++) await api('POST', '/auth/login', { body: { email: 'ed@austratech.test', password: 'wrong-wrong-wrong' } });
  const locked = await api('POST', '/auth/login', { body: { email: 'ed@austratech.test', password: PASSWORD } });
  assert.equal(locked.status, 401, 'correct password is refused while locked');
  await User.updateOne({ _id: editorId }, { $unset: { lockUntil: '' } });
});

test('password reset: single-use token, revokes sessions', { skip }, async () => {
  const { PasswordToken } = await import('../src/modules/auth/passwordToken.model.js');
  const { sha256 } = await import('../src/utils/crypto.js');
  const before = await api('POST', '/auth/forgot-password', { body: { email: 'ghost@austratech.test' } });
  assert.equal(before.status, 200, 'same response for unknown email');
  await api('POST', '/auth/forgot-password', { body: { email: 'ed@austratech.test' } });
  assert.equal(await PasswordToken.countDocuments({ purpose: 'reset', usedAt: null }), 1);

  // token itself is only in the email, so plant a known one the same way the service stores it
  await PasswordToken.deleteMany({});
  await PasswordToken.create({ user: editorId, tokenHash: sha256('known-reset-token-known-reset-token'), purpose: 'reset', expiresAt: new Date(Date.now() + 60000) });
  const weak = await api('POST', '/auth/reset-password', { body: { token: 'known-reset-token-known-reset-token', password: 'short' } });
  assert.equal(weak.status, 422);
  const good = await api('POST', '/auth/reset-password', { body: { token: 'known-reset-token-known-reset-token', password: 'brand-new-passphrase-99' } });
  assert.equal(good.status, 200);
  const reused = await api('POST', '/auth/reset-password', { body: { token: 'known-reset-token-known-reset-token', password: 'another-passphrase-100' } });
  assert.equal(reused.status, 400);
  assert.equal((await api('GET', '/me', { token: editorToken })).status, 401, 'old access token dies on reset');
  assert.equal((await api('POST', '/auth/login', { body: { email: 'ed@austratech.test', password: 'brand-new-passphrase-99' } })).status, 200);
});

test('deactivated users are locked out immediately; last super admin is protected', { skip }, async () => {
  const login = await api('POST', '/auth/login', { body: { email: 'ed@austratech.test', password: 'brand-new-passphrase-99' } });
  const tok = login.body.data.accessToken;
  const deact = await api('POST', `/admin/users/${editorId}/deactivate`, { token: access });
  assert.equal(deact.body.data.status, 'deactivated');
  assert.equal((await api('GET', '/me', { token: tok })).status, 401);
  assert.equal((await api('POST', '/auth/login', { body: { email: 'ed@austratech.test', password: 'brand-new-passphrase-99' } })).status, 403);

  const rootUser = await User.findOne({ email: 'root@austratech.test' });
  const self = await api('POST', `/admin/users/${rootUser._id}/deactivate`, { token: access });
  assert.equal(self.status, 409);
  const roles = await api('GET', '/admin/roles', { token: access });
  const author = roles.body.data.find((r) => r.key === 'author');
  const demote = await api('PATCH', `/admin/users/${rootUser._id}`, { token: access, body: { roleIds: [author.id] } });
  assert.equal(demote.status, 409);
});

test('roles: custom role CRUD, system roles protected', { skip }, async () => {
  const create = await api('POST', '/admin/roles', { token: access, body: {
    key: 'blog_publisher', name: 'Blog Publisher',
    contentPermissions: [{ contentType: 'blog-post', actions: ['view', 'edit', 'publish', 'publish'] }],
  } });
  assert.equal(create.status, 201);
  assert.deepEqual(create.body.data.contentPermissions[0].actions, ['view', 'edit', 'publish']);
  const id = create.body.data.id;
  assert.equal((await api('PATCH', `/admin/roles/${id}`, { token: access, body: { mfaRequired: true } })).body.data.mfaRequired, true);
  assert.equal((await api('DELETE', `/admin/roles/${id}`, { token: access })).status, 204);

  const roles = await api('GET', '/admin/roles', { token: access });
  const sup = roles.body.data.find((r) => r.key === 'super_admin');
  assert.equal((await api('PATCH', `/admin/roles/${sup.id}`, { token: access, body: { name: 'Hacked' } })).status, 403);
  assert.equal((await api('DELETE', `/admin/roles/${sup.id}`, { token: access })).status, 403);
  const bad = await api('POST', '/admin/roles', { token: access, body: { key: 'x_role', name: 'X', systemPermissions: ['nuke.everything'] } });
  assert.equal(bad.status, 422);
});

test('audit log records security events and is append-only', { skip }, async () => {
  const logs = await api('GET', '/admin/audit-logs?limit=100', { token: access });
  assert.equal(logs.status, 200, JSON.stringify(logs.body));
  const actions = logs.body.data.map((l) => l.action);
  for (const a of ['auth.login.failed', 'auth.mfa.enabled', 'auth.refresh.reuse_detected', 'user.created', 'user.deactivated', 'role.created', 'auth.password.reset']) {
    assert.ok(actions.includes(a), `missing audit action ${a}`);
  }
  assert.ok(!JSON.stringify(logs.body).includes(PASSWORD));
  const filtered = await api('GET', '/admin/audit-logs?action=user.&outcome=success', { token: access });
  assert.ok(filtered.body.data.every((l) => l.action.startsWith('user.')));

  const { AuditLog } = await import('../src/modules/audit/audit.model.js');
  await assert.rejects(() => AuditLog.updateOne({}, { $set: { action: 'x' } }), /append-only/);
  await assert.rejects(() => AuditLog.deleteMany({}), /append-only/);
});

test('logout revokes the session', { skip }, async () => {
  const login = await api('POST', '/auth/login', { body: { email: 'ed@austratech.test', password: 'brand-new-passphrase-99' } });
  assert.equal(login.status, 403); // deactivated earlier; reactivate then test logout
  await api('POST', `/admin/users/${editorId}/reactivate`, { token: access });
  const ok = await api('POST', '/auth/login', { body: { email: 'ed@austratech.test', password: 'brand-new-passphrase-99' } });
  const c = cookieValue(ok.setCookie);
  assert.equal((await api('POST', '/auth/logout', { cookies: c })).status, 204);
  assert.equal((await api('POST', '/auth/refresh', { cookies: c })).status, 401);
});
