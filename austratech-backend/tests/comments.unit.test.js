import './helpers/env.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { submission, moderation, countLinks } = await import('../src/modules/comments/comments.validation.js');

const valid = { postSlug: 'hello-world', name: 'Ann', email: 'ann@example.com', comment: 'Nice post', consent: true };
const accepts = (patch) => submission.safeParse({ ...valid, ...patch }).success;

test('comment form requires every field and consent', () => {
  assert.ok(accepts({}));
  for (const key of Object.keys(valid)) assert.ok(!accepts({ [key]: undefined }), key);
  for (const key of ['name', 'comment']) assert.ok(!accepts({ [key]: '   ' }), key);
  assert.ok(!accepts({ consent: false }));
  assert.ok(!accepts({ postSlug: '../admin' }));
  assert.ok(!accepts({ status: 'approved' }), 'the sender cannot choose a status');
  assert.ok(accepts({ comment: 'x'.repeat(2000) }));
  assert.ok(!accepts({ comment: 'x'.repeat(2001) }));
});

test('plain text only, in both the comment and the name', () => {
  for (const s of ['<b>bold</b>', '<script>alert(1)</script>', '<img src=x onerror=1', '<!-- hi -->']) {
    assert.ok(!accepts({ comment: s }), s);
    assert.ok(!accepts({ name: s }), s);
  }
  assert.ok(accepts({ comment: 'I <3 this, and 2 < 3' }));
});

test('at most 2 links in a comment and none in the name', () => {
  assert.equal(countLinks('https://www.a.com and www.b.com'), 2);
  assert.ok(accepts({ comment: 'http://a.com https://b.com' }));
  assert.ok(!accepts({ comment: 'http://a.com https://b.com www.c.com' }));
  assert.ok(!accepts({ comment: 'http://a.com,http://b.com,http://c.com' }));
  assert.ok(!accepts({ name: 'www.spam.example' }));
});

test('email is normalised and the name is one line', () => {
  const data = submission.parse({ ...valid, name: 'Ann\n Lee', email: '  Ann@Example.COM ' });
  assert.equal(data.email, 'ann@example.com');
  assert.equal(data.name, 'Ann Lee');
});

test('moderation cannot put a comment back to pending', () => {
  for (const status of ['approved', 'rejected', 'spam']) assert.ok(moderation.safeParse({ status }).success);
  assert.ok(!moderation.safeParse({ status: 'pending' }).success);
});
