// Runs only when TEST_MONGODB_URI points at a disposable replica-set database (it is wiped).
// Example: TEST_MONGODB_URI="mongodb://127.0.0.1:27017/austratech_test?replicaSet=rs0&directConnection=true" npm test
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
const { contentTypeDefinitions } = await import('../src/modules/content-types/definitions/index.js');
const { defineContentType } = await import('../src/modules/content-types/define.js');
const { syncDefinitions } = await import('../src/modules/content-types/sync.service.js');
const { ensureTypeIndexes } = await import('../src/modules/content-engine/indexes.js');
const { ContentEntry, ContentEntryVersion } = await import('../src/modules/content-engine/contentEntry.model.js');
const { AuditLog } = await import('../src/modules/audit/audit.model.js');
const { contentEvents, EVENTS } = await import('../src/modules/content-engine/events.js');

// A small type that exercises the engine without needing media or taxonomy modules (Step 5).
const note = defineContentType({
  key: 'note', name: 'Note', pluralName: 'Notes', titleField: 'title',
  fields: [
    { type: 'text', key: 'title', label: 'Title', required: true, maxLength: 60, searchable: true, public: true },
    { type: 'text', key: 'summary', label: 'Summary', required: true, maxLength: 100, public: true },
    { type: 'text', key: 'sku', label: 'SKU', maxLength: 20, unique: true },
    { type: 'number', key: 'rank', label: 'Rank', integer: true, indexed: true, public: true },
    { type: 'text', key: 'secret', label: 'Secret', maxLength: 50 },
    { type: 'reference', key: 'related', label: 'Related', to: 'note', indexed: true, public: true },
  ],
  defaultSort: { field: 'updatedAt' },
});

let server, base;
const tokens = {};
const ids = {};

async function api(method, path, { token, body, headers } = {}) {
  const h = { 'content-type': 'application/json', ...headers };
  if (token) h.authorization = `Bearer ${token}`;
  const res = await fetch(base + path, { method, headers: h, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, res };
}
const mkUser = async (email, role) => signAccessToken(await User.create({ email, name: email.split('@')[0], roles: [role._id], passwordHash: 'x'.repeat(20) }));
const N = '/admin/content/note';
const mk = (token, data = {}, extra = {}) => api('POST', N, { token, body: { data: { title: 'Launch plan', summary: 'Short summary', ...data }, ...extra } });

before(async () => {
  if (skip) return;
  await connectDB(URI);
  await mongoose.connection.dropDatabase();
  await ensureSystemRoles();
  const types = [...contentTypeDefinitions, note];
  await syncDefinitions(types);
  await ContentEntry.init();
  await ContentEntryVersion.init();
  await ensureTypeIndexes(types);

  const publisher = await Role.create({
    key: 'publisher', name: 'Publisher',
    contentPermissions: [{ contentType: '*', actions: ['view', 'create', 'edit', 'delete', 'approve', 'publish'] }],
  });
  tokens.root = await mkUser('root@austratech.test', await Role.findOne({ key: 'super_admin' }));
  tokens.editor = await mkUser('editor@austratech.test', await Role.findOne({ key: 'editor' }));
  tokens.author = await mkUser('author@austratech.test', await Role.findOne({ key: 'author' }));
  tokens.publisher = await mkUser('publisher@austratech.test', publisher);
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
});
after(async () => {
  if (skip) return;
  server.close();
  await disconnectDB();
});

test('create validates against the definition, generates a unique slug and records revision 1', { skip }, async () => {
  const a = await mk(tokens.editor);
  assert.equal(a.status, 201, JSON.stringify(a.body));
  assert.equal(a.body.data.slug, 'launch-plan');
  assert.equal(a.body.data.status, 'draft');
  assert.equal(a.body.data.version, 1);
  assert.equal(a.body.data.isLive, false);
  ids.a = a.body.data.id;

  const b = await mk(tokens.editor);
  assert.equal(b.body.data.slug, 'launch-plan-2');
  ids.b = b.body.data.id;

  assert.equal(await ContentEntryVersion.countDocuments({ entry: ids.a }), 1);

  const unknown = await mk(tokens.editor, { nope: 1 });
  assert.equal(unknown.status, 422);
  assert.equal(unknown.body.error.details[0].path, 'data.nope');

  const noTitle = await api('POST', N, { token: tokens.editor, body: { data: { summary: 'x' } } });
  assert.equal(noTitle.status, 422);

  const badNumber = await mk(tokens.editor, { rank: 1.5 });
  assert.equal(badNumber.status, 422);

  const manual = await mk(tokens.editor, {}, { slug: 'launch-plan' });
  assert.equal(manual.status, 409, 'manual slug collision');
  const badSlug = await mk(tokens.editor, {}, { slug: 'Not A Slug' });
  assert.equal(badSlug.status, 422);
});

test('drafts may be incomplete; incomplete entries cannot be submitted', { skip }, async () => {
  const r = await api('POST', N, { token: tokens.editor, body: { data: { title: 'Only a title' } } });
  assert.equal(r.status, 201);
  const submit = await api('POST', `${N}/${r.body.data.id}/submit`, { token: tokens.editor, body: { version: 1 } });
  assert.equal(submit.status, 422);
  assert.ok(submit.body.error.details.some((d) => d.path === 'data.summary'));
});

test('update: optimistic lock, no-op saves, history and status reset', { skip }, async () => {
  const stale = await api('PATCH', `${N}/${ids.a}`, { token: tokens.editor, body: { version: 99, data: { rank: 2 } } });
  assert.equal(stale.status, 409);

  const same = await api('PATCH', `${N}/${ids.a}`, { token: tokens.editor, body: { version: 1, data: { title: 'Launch plan' } } });
  assert.equal(same.body.data.version, 1, 'identical data does not create a revision');

  const u = await api('PATCH', `${N}/${ids.a}`, { token: tokens.editor, body: { version: 1, data: { rank: 2, secret: 'internal' }, summary: 'Added rank' } });
  assert.equal(u.status, 200, JSON.stringify(u.body));
  assert.equal(u.body.data.version, 2);
  assert.equal(u.body.data.data.rank, 2);

  const dropped = await api('PATCH', `${N}/${ids.a}`, { token: tokens.editor, body: { version: 2, data: { secret: null } } });
  assert.equal(dropped.body.data.data.secret, undefined, 'null removes a value');

  const retry = await api('PATCH', `${N}/${ids.a}`, { token: tokens.editor, body: { version: 2, data: { rank: 3 } } });
  assert.equal(retry.status, 409, 'second writer with an old version is refused');
  assert.equal((await api('GET', `${N}/${ids.a}/revisions`, { token: tokens.editor })).body.data.length, 3);
});

test('unique fields are enforced per type', { skip }, async () => {
  assert.equal((await mk(tokens.editor, { sku: 'SKU-1' })).status, 201);
  const dup = await mk(tokens.editor, { sku: 'SKU-1' });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error.details[0].path, 'data.sku');
});

test('list: search, filter, sort, pagination, and own-content scope for Authors', { skip }, async () => {
  const authorEntry = await mk(tokens.author, { title: 'Author draft', rank: 9 });
  assert.equal(authorEntry.status, 201);
  ids.authorEntry = authorEntry.body.data.id;

  const all = await api('GET', `${N}?limit=2&page=1`, { token: tokens.editor });
  assert.equal(all.status, 200);
  assert.equal(all.body.data.length, 2);
  assert.ok(all.body.meta.total >= 5);
  assert.ok(!('summary' in all.body.data[0].data), 'list rows carry listColumns only');

  const search = await api('GET', `${N}?q=author%20draft`, { token: tokens.editor });
  assert.deepEqual(search.body.data.map((e) => e.id), [ids.authorEntry]);
  const where = await api('GET', `${N}?where.rank=9`, { token: tokens.editor });
  assert.equal(where.body.data.length, 1);
  assert.equal((await api('GET', `${N}?where.secret=x`, { token: tokens.editor })).status, 422, 'only indexed fields filter');
  assert.equal((await api('GET', `${N}?sort=secret`, { token: tokens.editor })).status, 422);
  const sorted = await api('GET', `${N}?sort=-createdAt&limit=1`, { token: tokens.editor });
  assert.equal(sorted.body.data[0].id, ids.authorEntry);

  // Authors see only their own work, and get 404 (not 403) for other people's entries
  const mine = await api('GET', N, { token: tokens.author });
  assert.deepEqual(mine.body.data.map((e) => e.id), [ids.authorEntry]);
  assert.equal((await api('GET', `${N}/${ids.a}`, { token: tokens.author })).status, 404);
  assert.equal((await api('PATCH', `${N}/${ids.a}`, { token: tokens.author, body: { version: 1, data: { rank: 1 } } })).status, 404);
});

test('permissions are enforced on the server, per action', { skip }, async () => {
  assert.equal((await api('GET', N)).status, 401);
  assert.equal((await api('POST', `${N}/${ids.a}/approve`, { token: tokens.editor, body: { version: 3 } })).status, 403);
  assert.equal((await api('POST', `${N}/${ids.a}/publish`, { token: tokens.editor, body: { version: 3 } })).status, 403);
  assert.equal((await api('DELETE', `${N}/${ids.a}`, { token: tokens.editor })).status, 403);
  assert.equal((await api('GET', '/admin/content/ghost', { token: tokens.root })).status, 404);
  const got = await api('GET', `${N}/${ids.a}`, { token: tokens.editor });
  assert.ok(got.body.data.allowedActions.includes('submit'));
  assert.ok(!got.body.data.allowedActions.includes('publish'));
});

test('workflow: submit -> approve -> publish, with the reviewed version pinned', { skip }, async () => {
  const published = [];
  const on = (p) => published.push(p);
  contentEvents.on(EVENTS.PUBLISHED, on);

  const draftPublish = await api('POST', `${N}/${ids.a}/publish`, { token: tokens.publisher, body: { version: 3 } });
  assert.equal(draftPublish.status, 409, 'a draft cannot skip review');

  const submit = await api('POST', `${N}/${ids.a}/submit`, { token: tokens.editor, body: { version: 3 } });
  assert.equal(submit.body.data.status, 'in_review');
  const staleApprove = await api('POST', `${N}/${ids.a}/approve`, { token: tokens.publisher, body: { version: 2 } });
  assert.equal(staleApprove.status, 409);
  const approve = await api('POST', `${N}/${ids.a}/approve`, { token: tokens.publisher, body: { version: 3, note: 'Looks good' } });
  assert.equal(approve.body.data.status, 'approved');
  assert.equal(approve.body.data.reviewNote, 'Looks good');

  const pub = await api('POST', `${N}/${ids.a}/publish`, { token: tokens.publisher, body: { version: 3 } });
  assert.equal(pub.status, 200, JSON.stringify(pub.body));
  assert.equal(pub.body.data.status, 'published');
  assert.equal(pub.body.data.isLive, true);
  assert.equal(pub.body.data.liveVersion, 3);
  assert.ok(pub.body.data.publishedAt);
  assert.equal(published.length, 1);
  contentEvents.off(EVENTS.PUBLISHED, on);

  const raw = await ContentEntry.findById(ids.a).lean();
  assert.equal(raw.live.data.title, 'Launch plan');

  const again = await api('POST', `${N}/${ids.a}/publish`, { token: tokens.publisher, body: { version: 3 } });
  assert.equal(again.status, 409, 'republishing an unchanged version is refused');
});

test('editing a published entry leaves the live snapshot untouched until republished', { skip }, async () => {
  const edit = await api('PATCH', `${N}/${ids.a}`, { token: tokens.editor, body: { version: 3, data: { title: 'Launch plan v2' } } });
  assert.equal(edit.body.data.status, 'draft');
  assert.equal(edit.body.data.isLive, true);
  assert.equal(edit.body.data.hasUnpublishedChanges, true);
  assert.equal(edit.body.data.liveVersion, 3);
  assert.equal((await ContentEntry.findById(ids.a).lean()).live.data.title, 'Launch plan', 'public copy unchanged');
});

test('changing the slug of a live entry needs publish permission and is remembered', { skip }, async () => {
  const denied = await api('PATCH', `${N}/${ids.a}`, { token: tokens.editor, body: { version: 4, slug: 'new-url' } });
  assert.equal(denied.status, 403);

  const changed = await api('PATCH', `${N}/${ids.a}`, { token: tokens.publisher, body: { version: 4, slug: 'new-url' } });
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  assert.equal(changed.body.data.liveSlug, 'launch-plan', 'old URL keeps serving until republish');

  const taken = await api('PATCH', `${N}/${ids.b}`, { token: tokens.publisher, body: { version: 1, slug: 'launch-plan' } });
  assert.equal(taken.status, 409, 'a slug still used by a live entry cannot be reused');

  const slugEvents = [];
  const on = (p) => slugEvents.push(p);
  contentEvents.on(EVENTS.SLUG_CHANGED, on);
  await api('POST', `${N}/${ids.a}/submit`, { token: tokens.editor, body: { version: 5 } });
  await api('POST', `${N}/${ids.a}/approve`, { token: tokens.publisher, body: { version: 5 } });
  const pub = await api('POST', `${N}/${ids.a}/publish`, { token: tokens.publisher, body: { version: 5 } });
  contentEvents.off(EVENTS.SLUG_CHANGED, on);
  assert.equal(pub.body.data.liveSlug, 'new-url');
  assert.deepEqual(slugEvents.map((e) => [e.from, e.to]), [['launch-plan', 'new-url']]);
  assert.deepEqual((await ContentEntry.findById(ids.a).lean()).slugHistory.map((h) => h.slug), ['launch-plan']);
});

test('revisions: list, inspect, diff and restore without rewriting history', { skip }, async () => {
  const list = await api('GET', `${N}/${ids.a}/revisions`, { token: tokens.editor });
  const versions = list.body.data.map((r) => r.version);
  assert.deepEqual(versions, [...versions].sort((x, y) => y - x));
  assert.ok(list.body.data[0].isCurrent);
  assert.equal(list.body.data.find((r) => r.isLive).version, 5);
  assert.equal(list.body.data.at(-1).byEmail, 'editor@austratech.test', 'revision 1 is attributed to its author');
  assert.equal(list.body.data[0].byEmail, 'publisher@austratech.test', 'the slug change was made by the publisher');
  assert.ok(!('data' in list.body.data[0]), 'list omits content');

  const rev1 = await api('GET', `${N}/${ids.a}/revisions/1`, { token: tokens.editor });
  assert.equal(rev1.body.data.data.title, 'Launch plan');

  const diff = await api('GET', `${N}/${ids.a}/revisions/1/diff`, { token: tokens.editor });
  assert.ok(diff.body.data.changes.some((c) => c.field === 'title' && c.after === 'Launch plan v2'));
  assert.equal((await api('GET', `${N}/${ids.a}/revisions/99`, { token: tokens.editor })).status, 404);

  const before = (await ContentEntry.findById(ids.a).lean()).version;
  const restored = await api('POST', `${N}/${ids.a}/revisions/1/restore`, { token: tokens.editor, body: {} });
  assert.equal(restored.status, 200, JSON.stringify(restored.body));
  assert.equal(restored.body.data.data.title, 'Launch plan');
  assert.equal(restored.body.data.version, before + 1);
  assert.equal(restored.body.data.status, 'draft');
  assert.equal(restored.body.data.slug, 'new-url', 'restore never changes the URL');
  assert.equal(await ContentEntryVersion.countDocuments({ entry: ids.a }), before + 1, 'history only grows');
  assert.equal((await ContentEntryVersion.findOne({ entry: ids.a, version: before + 1 })).action, 'restore');
  await assert.rejects(() => ContentEntryVersion.updateOne({ entry: ids.a }, { $set: { summary: 'x' } }), /append-only/);
});

test('references must exist, match the type, and be published before the referrer can be', { skip }, async () => {
  const bad = await mk(tokens.editor, { related: '507f1f77bcf86cd799439011' });
  assert.equal(bad.status, 422);
  assert.equal(bad.body.error.details[0].path, 'data.related');

  const child = await mk(tokens.editor, { title: 'Child', related: ids.b });
  assert.equal(child.status, 201);
  ids.child = child.body.data.id;
  await api('POST', `${N}/${ids.child}/submit`, { token: tokens.editor, body: { version: 1 } });
  await api('POST', `${N}/${ids.child}/approve`, { token: tokens.publisher, body: { version: 1 } });
  const early = await api('POST', `${N}/${ids.child}/publish`, { token: tokens.publisher, body: { version: 1 } });
  assert.equal(early.status, 422, 'target b is not published');
  assert.match(early.body.error.details[0].message, /published first/);

  const self = await api('PATCH', `${N}/${ids.child}`, { token: tokens.editor, body: { version: 1, data: { related: ids.child } } });
  assert.equal(self.status, 422);
});

test('delete: blocked while live or referenced; archive/unpublish are the safe routes', { skip }, async () => {
  assert.equal((await api('DELETE', `${N}/${ids.a}`, { token: tokens.publisher })).status, 409, 'live entries cannot be deleted');
  assert.equal((await api('POST', `${N}/${ids.a}/archive`, { token: tokens.editor, body: {} })).status, 409, 'live entries cannot be archived');

  assert.equal((await api('DELETE', `${N}/${ids.b}`, { token: tokens.publisher })).status, 409, 'b is referenced by child');
  assert.equal((await api('DELETE', `${N}/${ids.child}`, { token: tokens.publisher })).status, 204);
  assert.equal((await api('DELETE', `${N}/${ids.b}`, { token: tokens.publisher })).status, 204);
  assert.equal((await api('GET', `${N}/${ids.b}`, { token: tokens.root })).status, 404);

  const unpub = await api('POST', `${N}/${ids.a}/unpublish`, { token: tokens.publisher, body: {} });
  assert.equal(unpub.body.data.status, 'archived');
  assert.equal(unpub.body.data.isLive, false);
  assert.equal((await ContentEntry.findById(ids.a).lean()).live, null);
  assert.equal((await api('POST', `${N}/${ids.a}/unpublish`, { token: tokens.publisher, body: {} })).status, 409);

  const edited = await api('PATCH', `${N}/${ids.a}`, { token: tokens.editor, body: { version: (await ContentEntry.findById(ids.a).lean()).version, data: { rank: 7 } } });
  assert.equal(edited.body.data.status, 'draft', 'editing an archived entry brings it back as a draft');
});

test('duplicate copies content as a new draft, without unique values', { skip }, async () => {
  const src = await mk(tokens.editor, { title: 'Original', sku: 'DUP-1' });
  const copy = await api('POST', `${N}/${src.body.data.id}/duplicate`, { token: tokens.editor });
  assert.equal(copy.status, 201, JSON.stringify(copy.body));
  assert.equal(copy.body.data.data.title, 'Original (copy)');
  assert.equal(copy.body.data.data.sku, undefined);
  assert.equal(copy.body.data.status, 'draft');
  assert.notEqual(copy.body.data.slug, src.body.data.slug);
});

test('preview: signed, time-limited, working copy only, public fields only', { skip }, async () => {
  const e = await mk(tokens.editor, { title: 'Secret plans', secret: 'do-not-leak', rank: 4 });
  const p = await api('POST', `${N}/${e.body.data.id}/preview`, { token: tokens.editor });
  assert.equal(p.status, 200);
  assert.ok(p.body.data.token && p.body.data.expiresAt);

  const read = await api('GET', `/preview?token=${encodeURIComponent(p.body.data.token)}`);
  assert.equal(read.status, 200, JSON.stringify(read.body));
  assert.equal(read.body.data.preview, true);
  assert.equal(read.body.data.data.title, 'Secret plans');
  assert.equal(read.body.data.data.secret, undefined, 'private fields never leave the server');
  assert.equal(read.res.headers.get('cache-control'), 'no-store');
  assert.match(read.res.headers.get('x-robots-tag'), /noindex/);

  const viaHeader = await api('GET', '/preview', { headers: { 'x-preview-token': p.body.data.token } });
  assert.equal(viaHeader.status, 200);
  assert.equal((await api('GET', '/preview?token=' + 'x'.repeat(40))).status, 401);
  assert.equal((await api('GET', '/preview')).status, 401);
  // an access token is not a preview token
  assert.equal((await api('GET', `/preview?token=${tokens.root}`)).status, 401);
  // authors cannot mint previews for other people's entries
  assert.equal((await api('POST', `${N}/${e.body.data.id}/preview`, { token: tokens.author })).status, 404);
});

test('a draft is never present in public form; only `live` is', { skip }, async () => {
  const { toPublic } = await import('../src/modules/content-engine/serialize.js');
  const draft = await ContentEntry.findOne({ type: 'note', status: 'draft', live: null }).lean();
  assert.equal(toPublic(note, draft, 'live'), null);
  const live = await mk(tokens.editor, { title: 'Live one' });
  const id = live.body.data.id;
  await api('POST', `${N}/${id}/submit`, { token: tokens.editor, body: { version: 1 } });
  await api('POST', `${N}/${id}/approve`, { token: tokens.publisher, body: { version: 1 } });
  await api('POST', `${N}/${id}/publish`, { token: tokens.publisher, body: { version: 1 } });
  const raw = await ContentEntry.findById(id).lean();
  const pub = toPublic(note, raw, 'live');
  assert.equal(pub.data.title, 'Live one');
  assert.deepEqual(Object.keys(pub.data).sort(), ['summary', 'title']);
});

test('every content action is audited with the actor', { skip }, async () => {
  const actions = new Set((await AuditLog.find({ targetType: 'content:note' }).lean()).map((l) => l.action));
  for (const a of ['content.created', 'content.updated', 'content.submitted', 'content.approved', 'content.published', 'content.unpublished', 'content.restored', 'content.deleted', 'content.duplicated', 'content.preview.created']) {
    assert.ok(actions.has(a), `missing audit action ${a}`);
  }
  const published = await AuditLog.findOne({ action: 'content.published' }).lean();
  assert.equal(published.actorEmail, 'publisher@austratech.test');
});

test('disabled types are not reachable through the engine', { skip }, async () => {
  await api('POST', '/admin/content-types/note/disable', { token: tokens.root });
  assert.equal((await api('GET', N, { token: tokens.root })).status, 404);
  await api('POST', '/admin/content-types/note/enable', { token: tokens.root });
});
