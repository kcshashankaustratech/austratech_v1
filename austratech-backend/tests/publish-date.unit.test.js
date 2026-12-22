// A1 + A2 rules that need no database.
import './helpers/env.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publishBody, publishedAtBody } from '../src/modules/content-engine/content.validation.js';
import { revalidationTargets } from '../src/modules/content-engine/revalidate.js';
import blogPost from '../src/modules/content-types/definitions/blog-post.js';
import { compileEntryValidator } from '../src/modules/content-types/validatorBuilder.js';

const ok = (b) => publishBody.safeParse({ version: 1, ...b });
const iso = (offsetMs) => new Date(Date.now() + offsetMs).toISOString();

test('A1: blog title allows 100 characters, SEO title stays at 60', () => {
  const title = blogPost.fields.find((f) => f.key === 'title');
  const seo = blogPost.fields.find((f) => f.key === 'seo').fields.find((f) => f.key === 'title');
  assert.equal(title.maxLength, 100);
  assert.equal(seo.maxLength, 60);
  const v = compileEntryValidator(blogPost, { mode: 'draft' });
  const issues = (t) => v.validate({ title: t }, { unknown: 'strip' }).issues?.filter((i) => i.path === 'title') ?? [];
  assert.equal(issues('x'.repeat(76)).length, 0);
  assert.equal(issues('x'.repeat(100)).length, 0);
  assert.equal(issues('x'.repeat(101)).length, 1);
});

test('A2: publish body accepts a past ISO date or plain date and returns a Date', () => {
  const a = ok({ publishedAt: '2026-10-27' });
  assert.ok(a.success, JSON.stringify(a.error?.issues));
  assert.equal(a.data.publishedAt.toISOString(), '2026-10-27T00:00:00.000Z');
  assert.ok(ok({ publishedAt: '2026-10-27T09:30:00+11:00' }).success);
  assert.ok(ok({}).success, 'publishedAt is optional');
});

test('A2: future, invalid and absurdly old dates are rejected', () => {
  assert.equal(ok({ publishedAt: iso(60 * 60 * 1000) }).success, false);
  assert.equal(ok({ publishedAt: '2999-01-01' }).success, false);
  assert.equal(ok({ publishedAt: 'yesterday' }).success, false);
  assert.equal(ok({ publishedAt: '1970-01-01' }).success, false);
  assert.equal(ok({ publishedAt: 12345 }).success, false);
});

test('A2: the date-correction body requires publishedAt and rejects unknown keys', () => {
  assert.equal(publishedAtBody.safeParse({}).success, false);
  assert.ok(publishedAtBody.safeParse({ publishedAt: '2026-10-27' }).success);
  assert.equal(publishedAtBody.safeParse({ publishedAt: '2026-10-27', status: 'x' }).success, false);
});

test('A3: publishing a type with public taxonomy fields also refreshes the taxonomy tag', () => {
  assert.ok(revalidationTargets(blogPost, ['hello']).tags.includes('taxonomy'));
  assert.ok(!revalidationTargets({ key: 'x', fields: [{ type: 'text', key: 't' }] }, []).tags.includes('taxonomy'));
});
