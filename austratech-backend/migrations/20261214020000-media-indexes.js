export async function up(db) {
  await db.collection('media_assets').createIndex({ kind: 1, createdAt: -1 }, { name: 'kind_1_createdAt_-1' });
}

export async function down(db) {
  await db.collection('media_assets').dropIndex('kind_1_createdAt_-1');
}
