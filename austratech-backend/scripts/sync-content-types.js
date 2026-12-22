// Deploy-time sync of code-defined content types into the database registry.
//   npm run types:sync -- --dry-run          show what would change (use in CI / before release)
//   npm run types:sync                       apply non-breaking changes
//   npm run types:sync -- --allow-breaking   apply breaking changes (only after a data migration)
import '../src/config/env.js';
import { connectDB, disconnectDB } from '../src/db/connection.js';
import { contentTypeDefinitions } from '../src/modules/content-types/definitions/index.js';
import { syncDefinitions } from '../src/modules/content-types/sync.service.js';
import { ensureTypeIndexes } from '../src/modules/content-engine/indexes.js';

const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run');
const allowBreaking = args.has('--allow-breaking');

let exitCode = 0;
try {
  await connectDB();
  const r = await syncDefinitions(contentTypeDefinitions, { dryRun, allowBreaking });
  console.log(dryRun ? 'DRY RUN (nothing written)' : 'Sync complete');
  console.log(`  created:   ${r.created.join(', ') || '-'}`);
  console.log(`  unchanged: ${r.unchanged.join(', ') || '-'}`);
  console.log(`  retired:   ${r.retired.join(', ') || '-'}`);
  for (const u of r.updated) {
    console.log(`  updated:   ${u.key} v${u.from} -> v${u.to}${u.breaking ? '  [BREAKING]' : ''}`);
    for (const c of u.changes) console.log(`      ${c.breaking ? '!' : '-'} ${c.message}`);
  }
  const ix = await ensureTypeIndexes(contentTypeDefinitions, { dryRun });
  console.log(`  indexes:   ${dryRun ? 'would create' : 'created'} ${ix.created.join(', ') || '-'}${ix.stale.length ? `  (stale, drop manually: ${ix.stale.join(', ')})` : ''}`);
  if (dryRun && r.updated.some((u) => u.breaking)) {
    console.log('\nBreaking changes need --allow-breaking and a data migration (npm run migrate:create).');
    exitCode = 2;
  }
} catch (err) {
  console.error(err.message);
  for (const d of err.details ?? err.issues ?? []) console.error(`  - ${d.path}: ${d.message}`);
  exitCode = 1;
} finally {
  await disconnectDB().catch(() => {});
}
process.exit(exitCode);
