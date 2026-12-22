import './helpers/env.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defineContentType, validateRegistry, DefinitionError } from '../src/modules/content-types/define.js';
import { compileEntryValidator, collectReferences, toPublicData, getIndexSpecs, isEmpty } from '../src/modules/content-types/validatorBuilder.js';
import { diffDefinitions, hashDefinition } from '../src/modules/content-types/diff.js';
import { checkRichText } from '../src/modules/content-types/richtext.js';
import { contentTypeDefinitions } from '../src/modules/content-types/definitions/index.js';
import { publiclyAvailable } from '../src/modules/content-types/availability.js';
import { FIELD_TYPE_KEYS } from '../src/modules/content-types/fieldTypes.js';

const base = (over = {}) => ({
  key: 'news-item', name: 'News', pluralName: 'News', titleField: 'title',
  fields: [{ type: 'text', key: 'title', label: 'Title', required: true, maxLength: 20 }],
  ...over,
});
const withFields = (...extra) => base({ fields: [...base().fields, ...extra] });
const issues = (fn) => { try { fn(); } catch (e) { if (e instanceof DefinitionError) return e.issues; throw e; } return []; };
const validator = (def, mode = 'publish') => compileEntryValidator(defineContentType(def), { mode });
const oid = 'a'.repeat(24);

test('all bundled definitions are valid and cross-consistent', () => {
  assert.equal(contentTypeDefinitions.length, 7);
  validateRegistry(contentTypeDefinitions);
});

test('every field type is covered by the catalogue', () => {
  assert.deepEqual([...FIELD_TYPE_KEYS].sort(), ['boolean', 'date', 'datetime', 'email', 'file', 'group', 'image', 'json', 'multiselect', 'number', 'reference', 'richtext', 'select', 'taxonomy', 'text', 'url']);
});

test('definition errors are specific and complete', () => {
  const i = issues(() => defineContentType(base({ titleField: 'nope', fields: [{ type: 'text', key: 'title', label: 'T' }, { type: 'bogus', key: 'q', label: 'Q' }] })));
  assert.ok(i.some((x) => x.message.includes('Unknown field type "bogus"')));
  assert.ok(issues(() => defineContentType(withFields({ type: 'text', key: 'title', label: 'dup' }))).some((x) => x.message.includes('Duplicate')));
  assert.ok(issues(() => defineContentType(withFields({ type: 'text', key: 'status', label: 'x' }))).some((x) => x.message.includes('reserved')));
  assert.ok(issues(() => defineContentType(base({ key: 'sync' }))).some((x) => x.message.includes('reserved')));
  assert.ok(issues(() => defineContentType(withFields({ type: 'text', key: 'x', label: 'X', requierd: true }))).length, 'typo in config rejected');
});

test('title must be a required text field; richtext/json cannot be indexed', () => {
  assert.ok(issues(() => defineContentType(base({ fields: [{ type: 'text', key: 'title', label: 'T' }] }))).some((x) => x.path === 'titleField'));
  assert.ok(issues(() => defineContentType(withFields({ type: 'richtext', key: 'b', label: 'B', indexed: true }))).length);
});

test('json fields need a justification', () => {
  assert.ok(issues(() => defineContentType(withFields({ type: 'json', key: 'j', label: 'J' }))).length);
  assert.equal(issues(() => defineContentType(withFields({ type: 'json', key: 'j', label: 'J', justification: 'Third-party widget config' }))).length, 0);
});

test('a default that fails its own field rules is rejected at definition time', () => {
  const i = issues(() => defineContentType(withFields({ type: 'select', key: 's', label: 'S', options: [{ value: 'a', label: 'A' }], default: 'z' })));
  assert.ok(i.some((x) => x.path.endsWith('default')));
});

test('visibleWhen must point at an earlier field', () => {
  assert.ok(issues(() => defineContentType(withFields({ type: 'text', key: 'a', label: 'A', visibleWhen: { field: 'b', equals: 'x' } }, { type: 'text', key: 'b', label: 'B' }))).length);
});

test('registry rejects unknown reference targets, taxonomies and templates', () => {
  const ref = defineContentType(withFields({ type: 'reference', key: 'r', label: 'R', to: 'ghost' }));
  assert.throws(() => validateRegistry([ref]), /unknown content type "ghost"/);
  const tax = defineContentType(withFields({ type: 'taxonomy', key: 't', label: 'T', taxonomy: 'ghost' }));
  assert.throws(() => validateRegistry([tax]), /Unknown taxonomy/);
  const tpl = defineContentType(base({ presentation: { listTemplate: 'made-up', publicRoute: '/x' } }));
  assert.throws(() => validateRegistry([tpl]), /Unknown template/);
});

test('publish mode enforces required; draft mode does not', () => {
  const def = base({ fields: [...base().fields, { type: 'text', key: 'body', label: 'Body', required: true }] });
  assert.equal(validator(def, 'draft').validate({}).success, true);
  const r = validator(def, 'publish').validate({ title: 'Hi' });
  assert.equal(r.success, false);
  assert.deepEqual(r.issues, [{ path: 'body', message: 'This field is required' }]);
});

test('drafts still reject malformed values and unknown fields', () => {
  const v = validator(withFields({ type: 'email', key: 'mail', label: 'M' }), 'draft');
  assert.equal(v.validate({ mail: 'nope' }).success, false);
  assert.equal(v.validate({ title: 'x', extra: 1 }).issues[0].message, 'Unknown field');
  assert.equal(v.validate({ title: 'x', extra: 1 }, { unknown: 'strip' }).success, true);
});

test('hidden fields are not required and their values are dropped', () => {
  const v = validator(withFields({ type: 'text', key: 'extra', label: 'E', required: true, visibleWhen: { field: 'title', equals: 'show' } }));
  assert.equal(v.validate({ title: 'show' }).success, false);
  assert.deepEqual(v.validate({ title: 'hide', extra: 'leak' }).data, { title: 'hide' });
});

test('defaults are applied; text is trimmed; empty strings count as missing', () => {
  const v = validator(withFields({ type: 'boolean', key: 'on', label: 'On', default: true }));
  assert.deepEqual(v.validate({ title: '  Hi  ' }).data, { title: 'Hi', on: true });
  assert.equal(v.validate({ title: '   ' }).success, false);
});

test('text limits, number, select, multiselect, date, datetime, url', () => {
  const v = validator(withFields(
    { type: 'number', key: 'n', label: 'N', integer: true, min: 1, max: 5 },
    { type: 'select', key: 's', label: 'S', options: [{ value: 'a', label: 'A' }] },
    { type: 'multiselect', key: 'm', label: 'M', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }], minItems: 1 },
    { type: 'date', key: 'd', label: 'D', min: '2026-01-01' },
    { type: 'datetime', key: 'dt', label: 'DT' },
    { type: 'url', key: 'u', label: 'U', allowRelative: true },
  ));
  const bad = v.validate({ title: 'x'.repeat(21), n: 1.5, s: 'z', m: ['a', 'a'], d: '2025-01-01', dt: 'yesterday', u: 'javascript:alert(1)' });
  assert.equal(bad.success, false);
  assert.deepEqual(bad.issues.map((i) => i.path).sort(), ['d', 'dt', 'm', 'n', 's', 'title', 'u']);
  const good = v.validate({ title: 'ok', n: 3, s: 'a', m: ['a', 'b'], d: '2026-05-01', dt: '2026-05-01T10:00:00Z', u: '/about-us' });
  assert.equal(good.success, true);
  assert.ok(good.data.dt instanceof Date);
  assert.equal(v.validate({ title: 'ok', u: '//evil.com' }).success, false);
});

test('groups validate each item and report item paths', () => {
  const v = validator(withFields({
    type: 'group', key: 'links', label: 'Links', maxItems: 2, minItems: 1,
    fields: [{ type: 'text', key: 'label', label: 'L', required: true }, { type: 'url', key: 'href', label: 'H', required: true }],
  }));
  const r = v.validate({ title: 'x', links: [{ label: 'a', href: 'https://a.com' }, { label: 'b' }] });
  assert.deepEqual(r.issues, [{ path: 'links.1.href', message: 'This field is required' }]);
  assert.equal(v.validate({ title: 'x', links: [{ label: 'a', href: 'https://a.com' }, { label: 'b', href: 'https://b.com' }, { label: 'c', href: 'https://c.com' }] }).success, false);
  assert.equal(v.validate({ title: 'x', links: [{ label: 'a', href: 'https://a.com', evil: 1 }] }).success, false);
});

test('media/reference ids must be object ids; multiple rejects duplicates', () => {
  const v = validator(withFields({ type: 'image', key: 'img', label: 'I' }, { type: 'image', key: 'gallery', label: 'G', multiple: true, maxItems: 2 }));
  assert.equal(v.validate({ title: 'x', img: 'not-an-id' }).success, false);
  assert.equal(v.validate({ title: 'x', gallery: [oid, oid] }).success, false);
  assert.equal(v.validate({ title: 'x', img: oid, gallery: [oid, 'b'.repeat(24)] }).success, true);
});

test('json rejects mongo operator keys and oversize payloads', () => {
  const v = validator(withFields({ type: 'json', key: 'j', label: 'J', justification: 'Needed for widget config', maxBytes: 100 }));
  assert.equal(v.validate({ title: 'x', j: { $where: '1' } }).success, false);
  assert.equal(v.validate({ title: 'x', j: { a: 'x'.repeat(200) } }).success, false);
  assert.equal(v.validate({ title: 'x', j: { a: [1, 2] } }).success, true);
});

test('rich text: allow-list only, safe links, images gated', () => {
  const p = (text, marks) => ({ type: 'paragraph', content: [{ type: 'text', text, marks }] });
  assert.deepEqual(checkRichText({ type: 'doc', content: [p('hi')] }), []);
  assert.ok(checkRichText({ type: 'doc', content: [{ type: 'script', content: [] }] }).length);
  assert.ok(checkRichText({ type: 'doc', content: [p('x', [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }])] }).length);
  assert.deepEqual(checkRichText({ type: 'doc', content: [p('x', [{ type: 'link', attrs: { href: 'https://ok.com' } }])] }), []);
  const img = { type: 'doc', content: [{ type: 'image', attrs: { mediaId: oid } }] };
  assert.ok(checkRichText(img).length);
  assert.deepEqual(checkRichText(img, { allowImages: true }), []);
  assert.ok(checkRichText({ type: 'doc', content: [{ type: 'heading', attrs: { level: 1 }, content: [] }] }).length);
  assert.ok(checkRichText('<p>raw html</p>').length);
});

test('isEmpty treats an empty rich-text doc as empty', () => {
  assert.ok(isEmpty({ type: 'doc', content: [{ type: 'paragraph' }] }));
  assert.ok(!isEmpty({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a' }] }] }));
  assert.ok(!isEmpty(0) && !isEmpty(false));
});

test('collectReferences finds relations in fields, groups and rich text', () => {
  const blog = contentTypeDefinitions.find((d) => d.key === 'blog-post');
  const refs = collectReferences(blog, {
    featuredImage: oid, writer: 'b'.repeat(24), tags: ['c'.repeat(24)],
    body: { type: 'doc', content: [{ type: 'image', attrs: { mediaId: 'd'.repeat(24) } }] },
    seo: { socialImage: 'e'.repeat(24) },
  });
  const by = (k) => refs.filter((r) => r.kind === k);
  assert.deepEqual(by('entry').map((r) => r.target), ['team-member']);
  assert.deepEqual(by('term').map((r) => r.target), ['tag']);
  assert.equal(by('media').length, 3);
  assert.ok(by('media').find((r) => r.path === 'featuredImage').rules.aspectRatio);
});

test('toPublicData exposes only public fields, including inside groups', () => {
  const def = defineContentType(withFields(
    { type: 'text', key: 'secret', label: 'S' },
    { type: 'group', key: 'g', label: 'G', public: true, fields: [{ type: 'text', key: 'a', label: 'A' }, { type: 'text', key: 'b', label: 'B', public: false }] },
  ));
  const title = { ...def.fields[0], public: true };
  const d = { ...def, fields: [title, ...def.fields.slice(1)] };
  assert.deepEqual(toPublicData(d, { title: 't', secret: 's', g: [{ a: '1', b: '2' }] }), { title: 't', g: [{ a: '1' }] });
  const blog = contentTypeDefinitions.find((x) => x.key === 'blog-post');
  assert.ok(!('internalNotes' in toPublicData(blog, { title: 'x', internalNotes: 'private' })));
});

test('index specs are partial per type; unique is per type', () => {
  const def = defineContentType(withFields({ type: 'text', key: 'code', label: 'C', unique: true }, { type: 'boolean', key: 'f', label: 'F', indexed: true }));
  const specs = getIndexSpecs(def);
  assert.equal(specs.length, 2);
  assert.deepEqual(specs[0].options.partialFilterExpression.type, 'news-item');
  assert.equal(specs[0].options.unique, true);
  assert.equal(specs[1].options.unique, false);
});

test('hash is stable and ignores enabled; diff flags breaking changes', () => {
  const a = defineContentType(withFields({ type: 'text', key: 'x', label: 'X' }, { type: 'select', key: 's', label: 'S', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] }));
  assert.equal(hashDefinition(a), hashDefinition({ ...a, enabled: false }));
  assert.equal(diffDefinitions(a, a).changes.length, 0);

  const edit = (fn) => { const c = structuredClone(a); fn(c); return diffDefinitions(a, c); };
  assert.equal(edit((c) => { c.fields.find((f) => f.key === 'x').label = 'Renamed'; }).breaking, false);
  assert.equal(edit((c) => { c.fields.push({ ...structuredClone(a.fields[0]), key: 'newOptional', required: false }); }).breaking, false);
  assert.equal(edit((c) => { c.fields.push({ ...structuredClone(a.fields[0]), key: 'newReq', required: true }); }).breaking, true);
  assert.equal(edit((c) => { c.fields.push({ ...structuredClone(a.fields[0]), key: 'newReqDef', required: true, default: 'hi' }); }).breaking, false);
  assert.equal(edit((c) => { c.fields = c.fields.filter((f) => f.key !== 'x'); }).breaking, true);
  assert.equal(edit((c) => { c.fields.find((f) => f.key === 'x').type = 'number'; }).breaking, true);
  assert.equal(edit((c) => { c.fields.find((f) => f.key === 's').options.pop(); }).breaking, true);
  assert.equal(edit((c) => { c.fields.find((f) => f.key === 's').options.push({ value: 'c', label: 'C' }); }).breaking, false);
  assert.equal(edit((c) => { c.fields[0].maxLength = 5; }).breaking, true);
  assert.equal(edit((c) => { c.fields[0].maxLength = 50; }).breaking, false);
  assert.equal(edit((c) => { c.fields.find((f) => f.key === 'x').deprecated = true; }).breaking, false);
});

test('a type is public only when its templates are approved by developers', () => {
  const blog = contentTypeDefinitions.find((d) => d.key === 'blog-post');
  const t = { enabled: true, retired: false, definition: blog };
  assert.equal(publiclyAvailable(t), false, 'templates ship unapproved until the frontend exists');
  assert.equal(publiclyAvailable({ ...t, definition: { ...blog, presentation: { ...blog.presentation, listTemplate: null, detailTemplate: null } } }), false);
});
