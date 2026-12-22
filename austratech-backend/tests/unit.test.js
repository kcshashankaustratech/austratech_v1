import './helpers/env.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AccessContext } from '../src/modules/roles/permissions.js';
import { SYSTEM_ROLES } from '../src/modules/roles/roles.seed.js';
import { encrypt, decrypt } from '../src/utils/crypto.js';
import { hashPassword, verifyPassword, passwordSchema } from '../src/modules/auth/password.js';
import { signAccessToken, verifyAccessToken, signMfaToken, verifyMfaToken } from '../src/modules/auth/token.service.js';

const role = (key) => SYSTEM_ROLES.find((r) => r.key === key);

test('super admin can do everything', () => {
  const a = new AccessContext([role('super_admin')]);
  assert.ok(a.can('anything', 'publish'));
  assert.ok(a.hasSystem('users.manage'));
});

test('editor can edit but not publish or manage users', () => {
  const a = new AccessContext([role('editor')]);
  assert.ok(a.can('blog-post', 'edit'));
  assert.ok(!a.can('blog-post', 'publish'));
  assert.ok(!a.hasSystem('users.manage'));
});

test('author is restricted to own content', () => {
  const a = new AccessContext([role('author')]);
  assert.deepEqual(a.content('service', 'edit'), { allowed: true, ownOnly: true });
  assert.deepEqual(a.content('service', 'delete'), { allowed: false, ownOnly: false });
});

test('per-content-type permissions only apply to that type', () => {
  const a = new AccessContext([{ contentPermissions: [{ contentType: 'blog-post', actions: ['publish'] }], systemPermissions: [] }]);
  assert.ok(a.can('blog-post', 'publish'));
  assert.ok(!a.can('service', 'publish'));
});

test('ownOnly is dropped when another role grants unrestricted access', () => {
  const a = new AccessContext([role('author'), role('editor')]);
  assert.equal(a.content('x', 'edit').ownOnly, false);
});

test('mfa is required for admin and super admin only', () => {
  assert.ok(new AccessContext([role('admin')]).mfaRequired);
  assert.ok(!new AccessContext([role('editor')]).mfaRequired);
});

test('encrypt/decrypt round trip and tamper detection', () => {
  const c = encrypt('JBSWY3DPEHPK3PXP');
  assert.equal(decrypt(c), 'JBSWY3DPEHPK3PXP');
  const parts = c.split('.');
  parts[2] = Buffer.from('tampered').toString('base64url');
  assert.throws(() => decrypt(parts.join('.')));
});

test('argon2id hashing verifies correct password only', async () => {
  const h = await hashPassword('correct horse battery');
  assert.ok(h.startsWith('$argon2id$'));
  assert.ok(await verifyPassword(h, 'correct horse battery'));
  assert.ok(!(await verifyPassword(h, 'wrong')));
});

test('password policy', () => {
  assert.ok(!passwordSchema.safeParse('short').success);
  assert.ok(passwordSchema.safeParse('a-long-enough-passphrase').success);
});

test('token types are not interchangeable', () => {
  const user = { _id: '507f1f77bcf86cd799439011', tokenVersion: 3 };
  assert.equal(verifyAccessToken(signAccessToken(user)).ver, 3);
  assert.throws(() => verifyAccessToken(signMfaToken(user, 'mfa_challenge')));
  assert.throws(() => verifyMfaToken(signMfaToken(user, 'mfa_challenge'), 'mfa_enroll'));
});
