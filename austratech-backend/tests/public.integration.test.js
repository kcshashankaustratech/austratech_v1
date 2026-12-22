import './helpers/env.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const URI = process.env.TEST_MONGODB_URI;
if (URI) process.env.MONGODB_URI = URI;
process.env.PUBLIC_ALLOW_UNAPPROVED_TEMPLATES = 'true';
const { createApp } = await import('../src/app.js');
const { connectDB, disconnectDB } = await import('../src/db/connection.js');
const mongoose = (await import('mongoose')).default;
const { contentTypeDefinitions } = await import('../src/modules/content-types/definitions/index.js');
const { syncDefinitions } = await import('../src/modules/content-types/sync.service.js');
const { ContentEntry } = await import('../src/modules/content-engine/contentEntry.model.js');
const { Term } = await import('../src/modules/taxonomy/taxonomy.routes.js');
const { invalidate } = await import('../src/modules/content-types/registry.service.js');

test('public API serves live snapshots only, with relationships expanded', { skip: !URI && 'TEST_MONGODB_URI not set' }, async (t) => {
  await connectDB();
  await mongoose.connection.db.dropDatabase();
  await syncDefinitions(contentTypeDefinitions);
  const server = createApp().listen(0);
  t.after(async () => { server.close(); await disconnectDB(); });
  const get = async (url) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/public${url}`);
    const body = await res.text();
    return { status: res.status, body, json: body.startsWith('{') ? JSON.parse(body) : null };
  };
  const term = await Term.create({ taxonomy: 'blog-category', name: 'News', slug: 'news' });
  const entry = (slug, live) => ({ type: 'blog-post', slug, status: 'draft', data: { title: 'SECRET DRAFT' }, live, publishedAt: new Date() });
  await ContentEntry.collection.insertMany([
    entry('hello', { slug: 'hello', publishedAt: new Date(), data: { title: 'Hello', category: String(term._id), internalNotes: 'staff only' } }),
    entry('draft-only', null),
  ]);

  const list = await get('/content/blog-post?category=news&q=hel');
  assert.equal(list.json.meta.total, 1, list.body);
  assert.equal(list.json.data[0].data.category.slug, 'news');
  assert.doesNotMatch(list.body, /SECRET|staff only/);
  assert.equal((await get('/content/blog-post?q=secret')).json.meta.total, 0);
  assert.equal((await get('/content/blog-post/hello')).status, 200);
  assert.equal((await get('/content/blog-post/draft-only')).status, 404);
  assert.equal((await get('/content/nope')).status, 404);
  assert.match((await get('/sitemap.xml')).body, /\/blog\/hello/);

  // A3: public taxonomies. Counts include live entries only; no ids leak.
  const unused = await Term.create({ taxonomy: 'blog-category', name: 'Unused', slug: 'unused' });
  await ContentEntry.collection.insertOne(entry('second', { slug: 'second', publishedAt: new Date(), data: { title: 'Second', category: String(term._id), tags: [] } }));
  await ContentEntry.collection.insertOne({ ...entry('hidden', null), data: { title: 'Hidden', category: String(unused._id) } }); // draft: must not be counted
  const tax = await get('/taxonomies');
  assert.equal(tax.status, 200);
  assert.ok(tax.json.data.some((x) => x.key === 'blog-category' && x.name));
  assert.ok(!tax.json.data.some((x) => x.key === 'ghost'));
  const terms = await get('/taxonomies/blog-category');
  assert.deepEqual(terms.json.data.map((x) => [x.slug, x.count]), [['news', 2], ['unused', 0]]);
  assert.deepEqual(Object.keys(terms.json.data[0]).sort(), ['count', 'name', 'slug']);
  assert.doesNotMatch(terms.body, new RegExp(String(term._id)));
  assert.deepEqual((await get('/taxonomies/blog-category?inUse=true')).json.data.map((x) => x.slug), ['news']);
  assert.equal((await get('/taxonomies/blog-category?inUse=maybe')).status, 422);
  assert.equal((await get('/taxonomies/ghost')).status, 404);
  // A taxonomy is exposed only while a publicly available type uses it.
  assert.equal((await get('/taxonomies/project-category')).status, 200);
  await mongoose.connection.db.collection('content_types').updateOne({ key: 'project' }, { $set: { enabled: false } });
  invalidate();
  assert.equal((await get('/taxonomies/project-category')).status, 404);
});
