// Production runs with autoIndex off, so indexes for the content-type registry are created here.
export async function up(db) {
  await db.collection('content_types').createIndex({ key: 1 }, { unique: true, name: 'key_1' });
  await db.collection('content_type_versions').createIndex({ key: 1, version: 1 }, { unique: true, name: 'key_1_version_1' });
}

export async function down(db) {
  await db.collection('content_types').dropIndex('key_1');
  await db.collection('content_type_versions').dropIndex('key_1_version_1');
}
