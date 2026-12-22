const indexes = [
  [{ post: 1, status: 1, createdAt: 1 }, { name: 'post_1_status_1_createdAt_1' }],
  [{ status: 1, createdAt: -1 }, { name: 'status_1_createdAt_-1' }],
  [{ email: 1 }, { name: 'email_1' }],
  [{ purgeAt: 1 }, { name: 'purgeAt_1', expireAfterSeconds: 0 }],
];
// The seed only inserts missing roles, so existing databases need the new permission added here.
const roles = { key: { $in: ['super_admin', 'admin'] } };

export async function up(db) {
  for (const [key, options] of indexes) await db.collection('comments').createIndex(key, options);
  await db.collection('roles').updateMany(roles, { $addToSet: { systemPermissions: 'comments.manage' } });
}

export async function down(db) {
  for (const [, { name }] of indexes) await db.collection('comments').dropIndex(name);
  await db.collection('roles').updateMany({}, { $pull: { systemPermissions: 'comments.manage' } });
}
