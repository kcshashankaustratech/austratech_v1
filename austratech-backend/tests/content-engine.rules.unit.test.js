// Pure rules: no database, no HTTP.
import './helpers/env.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planTransition, assertTransition, ACTIONS } from '../src/modules/content-engine/workflow.js';
import { slugify, uniqueSlug, SLUG_PATTERN } from '../src/modules/content-engine/slug.js';

const plan = (o) => planTransition({ status: 'draft', isLive: false, requireApproval: true, ...o });

test('submit: only drafts go to review', () => {
  assert.deepEqual(plan({ action: 'submit' }), { ok: true, to: 'in_review' });
  for (const status of ['in_review', 'approved', 'published', 'archived']) assert.equal(plan({ action: 'submit', status }).ok, false, status);
});

test('approve / reject only apply to entries under review', () => {
  assert.deepEqual(plan({ action: 'approve', status: 'in_review' }), { ok: true, to: 'approved' });
  assert.equal(plan({ action: 'approve', status: 'draft' }).ok, false);
  assert.deepEqual(plan({ action: 'reject', status: 'in_review' }), { ok: true, to: 'draft' });
  assert.deepEqual(plan({ action: 'reject', status: 'approved' }), { ok: true, to: 'draft' });
  assert.equal(plan({ action: 'reject', status: 'draft' }).ok, false);
});

test('publish with approval required: approved only; approvers may approve-and-publish from review; drafts never', () => {
  assert.deepEqual(plan({ action: 'publish', status: 'approved' }), { ok: true, to: 'published' });
  assert.equal(plan({ action: 'publish', status: 'draft', canApprove: true }).ok, false);
  assert.equal(plan({ action: 'publish', status: 'in_review' }).ok, false);
  assert.deepEqual(plan({ action: 'publish', status: 'in_review', canApprove: true }), { ok: true, to: 'published' });
  assert.equal(plan({ action: 'publish', status: 'archived', canApprove: true }).ok, false);
});

test('publish without approval requirement may start from draft', () => {
  assert.deepEqual(plan({ action: 'publish', status: 'draft', requireApproval: false }), { ok: true, to: 'published' });
  assert.equal(plan({ action: 'publish', status: 'archived', requireApproval: false }).ok, false);
});

test('republishing an unchanged version is refused', () => {
  const r = plan({ action: 'publish', status: 'published', isLive: true, upToDate: true });
  assert.equal(r.ok, false);
  assert.match(r.reason, /already published/);
});

test('unpublish needs a live snapshot; archive refuses live entries', () => {
  assert.deepEqual(plan({ action: 'unpublish', status: 'published', isLive: true }), { ok: true, to: 'archived' });
  // an edited published entry is a draft with a live snapshot: still unpublishable
  assert.deepEqual(plan({ action: 'unpublish', status: 'draft', isLive: true }), { ok: true, to: 'archived' });
  assert.equal(plan({ action: 'unpublish', status: 'draft' }).ok, false);
  assert.equal(plan({ action: 'archive', status: 'draft', isLive: true }).ok, false);
  assert.deepEqual(plan({ action: 'archive', status: 'draft' }), { ok: true, to: 'archived' });
  assert.equal(plan({ action: 'archive', status: 'archived' }).ok, false);
});

test('assertTransition throws a 409 with the reason; unknown actions are rejected', () => {
  assert.throws(() => assertTransition({ action: 'approve', status: 'draft', isLive: false, requireApproval: true }), (e) => e.statusCode === 409 && /in review/.test(e.message));
  assert.equal(plan({ action: 'explode' }).ok, false);
  assert.ok(ACTIONS.every((a) => typeof a === 'string'));
});

test('slugify folds accents and punctuation, and respects the maximum length', () => {
  assert.equal(slugify('Hello, Wörld! 2026'), 'hello-world-2026');
  assert.equal(slugify('  R&D   at  Austratech  '), 'r-and-d-at-austratech');
  assert.equal(slugify('日本語'), '');
  assert.equal(slugify('a'.repeat(100), 20).length, 20);
  assert.equal(slugify('ends-with-dash-----', 14), 'ends-with-dash');
  for (const s of ['x', 'a-b-c', 'post-2']) assert.match(s, SLUG_PATTERN);
  for (const s of ['-a', 'a--b', 'A', 'a_b', 'a/b']) assert.doesNotMatch(s, SLUG_PATTERN);
});

test('uniqueSlug appends the next free number within the length limit', async () => {
  const taken = new Set(['news', 'news-2', 'news-3']);
  assert.equal(await uniqueSlug('news', async (s) => taken.has(s)), 'news-4');
  assert.equal(await uniqueSlug('fresh', async (s) => taken.has(s)), 'fresh');
  assert.equal(await uniqueSlug('abcdefghij', async (s) => s === 'abcdefghij', 10), 'abcdefgh-2');
  assert.equal(await uniqueSlug('x', async () => true, 80, 5), null);
});
