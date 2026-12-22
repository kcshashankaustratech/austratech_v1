// Production runs with autoIndex off. Base indexes for the content engine collections.
// (Per-field indexes for `indexed`/`unique` content-type fields are applied by `npm run types:sync`.)
const entry = [
  [{ type: 1, slug: 1 }, { name: 'type_slug_unique', unique: true, partialFilterExpression: { slug: { $type: 'string' } } }],
  [{ type: 1, 'live.slug': 1 }, { name: 'type_liveSlug_unique', unique: true, partialFilterExpression: { 'live.slug': { $type: 'string' } } }],
  [{ type: 1, status: 1, updatedAt: -1 }, { name: 'type_status_updated' }],
  [{ type: 1, author: 1, updatedAt: -1 }, { name: 'type_author_updated' }],
  [{ type: 1, publishedAt: -1 }, { name: 'type_published' }],
  [{ refIds: 1 }, { name: 'refIds' }],
  [{ liveRefIds: 1 }, { name: 'liveRefIds' }],
];

export async function up(db) {
  for (const [key, options] of entry) await db.collection('content_entries').createIndex(key, options);
  await db.collection('content_entry_versions').createIndex({ entry: 1, version: 1 }, { unique: true, name: 'entry_1_version_1' });
}

export async function down(db) {
  for (const [, { name }] of entry) await db.collection('content_entries').dropIndex(name);
  await db.collection('content_entry_versions').dropIndex('entry_1_version_1');
}
