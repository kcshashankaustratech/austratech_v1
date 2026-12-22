import mongoose from 'mongoose';
import { getIndexSpecs } from '../content-types/validatorBuilder.js';

/**
 * Per-type indexes for `indexed` / `unique` fields (partial on `type`, so each type owns its own).
 * Called after `types:sync`. Creating a unique index fails if existing entries already hold duplicates:
 * fix the data first. Indexes for fields no longer indexed are reported, never dropped automatically.
 * @returns {{created: string[], existing: string[], stale: string[]}}
 */
export async function ensureTypeIndexes(definitions, { dryRun = false } = {}) {
  const col = mongoose.connection.collection('content_entries');
  const have = new Set((await col.indexes().catch(() => [])).map((i) => i.name));
  const wanted = new Set();
  const out = { created: [], existing: [], stale: [] };

  for (const def of definitions) {
    for (const { key, options } of getIndexSpecs(def)) {
      wanted.add(options.name);
      if (have.has(options.name)) { out.existing.push(options.name); continue; }
      if (!dryRun) await col.createIndex(key, options);
      out.created.push(options.name);
    }
  }
  out.stale = [...have].filter((n) => n.startsWith('ct_') && !wanted.has(n));
  return out;
}
