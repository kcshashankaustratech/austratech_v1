import './helpers/env.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { submission } = await import('../src/modules/enquiries/enquiries.validation.js');
const { notificationEmail } = await import('../src/modules/enquiries/enquiries.service.js');

const valid = { name: 'A', email: 'a@b.com', phone: '0412 345 678', company: 'Acme', message: 'Hi', consent: true };
const accepts = (patch) => submission.safeParse({ ...valid, ...patch }).success;

test('contact form requires every field and consent', () => {
  assert.ok(accepts({}));
  for (const key of Object.keys(valid)) assert.ok(!accepts({ [key]: undefined }), key);
  for (const key of ['name', 'company', 'message']) assert.ok(!accepts({ [key]: '   ' }), key);
  assert.ok(!accepts({ consent: false }));
  assert.ok(accepts({ message: 'x'.repeat(3000) }));
  assert.ok(!accepts({ message: 'x'.repeat(3001) }));
});

test('phone: 7 to 20 characters of digits, +, spaces, hyphens and brackets', () => {
  for (const phone of ['1234567', '+61 (02) 9000-1234', '1'.repeat(20)]) assert.ok(accepts({ phone }), phone);
  for (const phone of ['123456', '1'.repeat(21), '0412 345 abc', '0412.345.678', '-------']) assert.ok(!accepts({ phone }), phone);
});

test('notification email carries the details and keeps visitor input out of headers', () => {
  const mail = notificationEmail({ ...valid, name: 'Eve\nEmail: fake@x.com', message: 'Line 1\nLine 2' });
  assert.equal(mail.subject, 'New website enquiry');
  assert.equal(mail.replyTo, 'a@b.com');
  assert.match(mail.text, /^Name: Eve Email: fake@x\.com$/m);
  assert.match(mail.text, /Phone: 0412 345 678\nCompany: Acme\n\nMessage:\nLine 1\nLine 2$/);
});
