import './helpers/env.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const URI = process.env.TEST_MONGODB_URI;
if (URI) process.env.MONGODB_URI = URI;
const { createApp } = await import('../src/app.js');
const { connectDB, disconnectDB } = await import('../src/db/connection.js');
const mongoose = (await import('mongoose')).default;
const { ensureSystemRoles } = await import('../src/modules/roles/roles.seed.js');
const { Role } = await import('../src/modules/roles/role.model.js');
const { User } = await import('../src/modules/users/user.model.js');
const { signAccessToken } = await import('../src/modules/auth/token.service.js');
const { Enquiry } = await import('../src/modules/enquiries/enquiries.routes.js');
const { logger } = await import('../src/core/logger.js');

test('taxonomy, menus, settings, redirects and enquiries', { skip: !URI && 'TEST_MONGODB_URI not set' }, async (t) => {
  await connectDB();
  await mongoose.connection.db.dropDatabase();
  await ensureSystemRoles();
  const role = await Role.findOne({ superAdmin: true });
  const token = signAccessToken(await User.create({ name: 'Root', email: 'root@example.com', passwordHash: 'x', roles: [role._id] }));
  const server = createApp().listen(0);
  t.after(async () => { server.close(); await disconnectDB(); });
  const call = async (method, url, body, auth = true) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/v1${url}`, { method, body: body && JSON.stringify(body), headers: { 'content-type': 'application/json', ...(auth && { authorization: `Bearer ${token}` }) } });
    const raw = await res.text();
    return { status: res.status, data: raw ? JSON.parse(raw).data : null };
  };

  const term = await call('POST', '/admin/taxonomies/tag', { name: 'Cloud Apps' });
  assert.equal(term.data.slug, 'cloud-apps');
  assert.equal((await call('DELETE', `/admin/taxonomies/tag/${term.data.id}`)).status, 204);

  assert.equal((await call('PUT', '/admin/menus/header', { items: [{ label: 'x', url: 'javascript:alert(1)' }] })).status, 422);
  assert.equal((await call('PUT', '/admin/menus/header', { items: [{ label: 'About', url: '/about-us' }] })).status, 200);
  assert.equal((await call('GET', '/public/menus/header', null, false)).data.items.length, 1);

  await call('PATCH', '/admin/settings', { companyName: 'Austratech', enquiryRecipient: 'a@example.com' });
  assert.deepEqual((await call('GET', '/public/settings', null, false)).data, { companyName: 'Austratech' });

  await call('POST', '/admin/redirects', { from: '/a', to: '/b' });
  await call('POST', '/admin/redirects', { from: '/b', to: '/c' });
  assert.equal((await call('GET', '/admin/redirects')).data.find((r) => r.from === '/a').to, '/c');
  assert.equal((await call('POST', '/admin/redirects', { from: '/c', to: '/a' })).status, 409);
  assert.equal((await call('POST', '/admin/redirects', { from: '/d', to: '//evil.com' })).status, 422);

  const enquiry = { name: 'A', email: 'a@b.com', phone: '+61 (02) 9000-1234', company: 'Acme', message: 'Hi', consent: true };
  const mail = t.mock.method(logger, 'info'); // the development mailer writes through logger.info
  const sent = () => mail.mock.calls.map((c) => c.arguments[0]).filter((a) => a?.subject === 'New website enquiry');
  assert.equal((await call('POST', '/public/enquiries', enquiry, false)).status, 201);
  assert.equal(sent().length, 1);
  assert.equal(sent()[0].to, 'a@example.com');
  assert.equal(sent()[0].replyTo, 'a@b.com');
  for (const value of ['Acme', '+61 (02) 9000-1234', 'Hi']) assert.ok(sent()[0].text.includes(value), value);
  for (const missing of ['phone', 'company']) {
    const { [missing]: _omitted, ...partial } = enquiry;
    assert.equal((await call('POST', '/public/enquiries', partial, false)).status, 422, missing);
  }
  assert.equal((await call('POST', '/public/enquiries', { ...enquiry, website: 'spam' }, false)).status, 201);
  assert.equal((await call('POST', '/public/enquiries', { ...enquiry, consent: false }, false)).status, 422);
  assert.equal(await Enquiry.countDocuments(), 1);
  assert.equal(sent().length, 1, 'no email for honeypot or rejected submissions');
  for (const q of ['9000-1234', 'acme']) assert.equal((await call('GET', `/admin/enquiries?q=${q}`)).data.length, 1, q);
  assert.equal((await call('GET', '/admin/enquiries?q=nomatch')).data.length, 0);
  assert.equal((await call('GET', '/admin/enquiries', null, false)).status, 401);
});
