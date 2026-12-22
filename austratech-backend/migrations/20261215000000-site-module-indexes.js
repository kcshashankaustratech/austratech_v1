const indexes = [
  ['taxonomy_terms', { taxonomy: 1, slug: 1 }, { name: 'taxonomy_1_slug_1', unique: true }],
  ['redirects', { from: 1 }, { name: 'from_1', unique: true }],
  ['enquiries', { expiresAt: 1 }, { name: 'expiresAt_1', expireAfterSeconds: 0 }],
  ['enquiries', { status: 1, createdAt: -1 }, { name: 'status_1_createdAt_-1' }],
];
// Old static-site URLs from the requirements addendum.
const redirects = [['/index.html', '/'], ['/index.php', '/'], ['/about-us.html', '/about-us'], ['/services.html', '/services'],
  ['/portfolio.html', '/portfolio'], ['/teams.html', '/team'], ['/contact-us.html', '/contact-us']];

export async function up(db) {
  for (const [col, key, options] of indexes) await db.collection(col).createIndex(key, options);
  for (const [from, to] of redirects) {
    await db.collection('redirects').updateOne({ from }, { $setOnInsert: { from, to, status: 301, createdAt: new Date() } }, { upsert: true });
  }
}
export async function down(db) {
  for (const [col, , { name }] of indexes) await db.collection(col).dropIndex(name);
}
