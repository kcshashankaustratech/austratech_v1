// Pure serialisation helpers (need the real dependencies installed, but no database).
import './helpers/env.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defineContentType } from '../src/modules/content-types/define.js';
import { buildSearchText, diffData, richTextToPlain, toAdmin, toPublic } from '../src/modules/content-engine/serialize.js';

const def = defineContentType({
  key: 'note', name: 'Note', pluralName: 'Notes', titleField: 'title',
  fields: [
    { type: 'text', key: 'title', label: 'Title', required: true, maxLength: 60, searchable: true, public: true },
    { type: 'richtext', key: 'body', label: 'Body', searchable: true, public: true },
    { type: 'text', key: 'secret', label: 'Secret', maxLength: 50 },
    { type: 'group', key: 'links', label: 'Links', public: true, fields: [{ type: 'text', key: 'label', label: 'Label', maxLength: 20 }, { type: 'text', key: 'hidden', label: 'Hidden', maxLength: 20, public: false }] },
  ],
});
const doc = (t) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }, { type: 'paragraph', content: [{ type: 'text', text: 'second' }] }] });

test('rich text becomes plain text for search; search text covers searchable fields only', () => {
  assert.equal(richTextToPlain(doc('Hello  world')), 'Hello world second');
  assert.equal(buildSearchText(def, { title: 'Big NEWS', body: doc('Details'), secret: 'nope' }), 'big news details second');
});

test('public output exposes only fields flagged public (and public group children)', () => {
  const entry = { _id: '507f1f77bcf86cd799439011', type: 'note', slug: 's', publishedAt: new Date(), live: { slug: 's', publishedAt: new Date(), data: { title: 'T', secret: 'x', links: [{ label: 'L', hidden: 'h' }] } }, data: { title: 'Working', secret: 'y' } };
  const pub = toPublic(def, entry, 'live');
  assert.deepEqual(pub.data, { title: 'T', links: [{ label: 'L' }] });
  assert.equal(toPublic(def, entry, 'working').data.title, 'Working');
  assert.equal(toPublic(def, { ...entry, live: null }, 'live'), null);
});

test('admin output flags unpublished changes and the live version', () => {
  const entry = { _id: '507f1f77bcf86cd799439011', type: 'note', status: 'draft', version: 4, data: { title: 'T' }, live: { version: 3, slug: 'old' }, slug: 'new' };
  const a = toAdmin(entry, def, { allowedActions: ['edit'] });
  assert.deepEqual([a.isLive, a.liveVersion, a.hasUnpublishedChanges, a.liveSlug], [true, 3, true, 'old']);
  assert.equal(toAdmin({ ...entry, live: null }, def).hasUnpublishedChanges, false);
});

test('diffData reports changed fields in definition order', () => {
  const d = diffData(def, { title: 'A', secret: 's' }, { title: 'B', secret: 's', body: doc('x') });
  assert.deepEqual(d.map((c) => c.field), ['title', 'body']);
  assert.equal(d[0].label, 'Title');
});
