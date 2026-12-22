import { AppError } from '../../core/AppError.js';
import { logger } from '../../core/logger.js';
import * as audit from '../audit/audit.service.js';
import { AUDIT } from '../audit/audit.actions.js';
import { ContentType, ContentTypeVersion } from './contentType.model.js';
import { diffDefinitions, hashDefinition } from './diff.js';
import { validateRegistry } from './define.js';
import { invalidate } from './registry.service.js';

const isDup = (err) => err?.code === 11000;

/**
 * Deploy-time sync: code definitions -> database registry.
 *  - new type            -> version 1
 *  - changed definition  -> next version + immutable snapshot (breaking changes need allowBreaking)
 *  - unchanged           -> no-op (idempotent, safe to run on every deploy)
 *  - missing from code   -> retired + disabled (never deleted: entries still reference it)
 * No transaction is needed: each step is a single-document write, the unique (key, version) snapshot
 * claims the version number, and a crash between steps heals on the next run.
 *
 * @param {object[]} definitions output of defineContentType()
 */
export async function syncDefinitions(definitions, { dryRun = false, allowBreaking = false, actor = null, ctx = {} } = {}) {
  validateRegistry(definitions);
  const existing = new Map((await ContentType.find().lean()).map((t) => [t.key, t]));
  const inCode = new Set(definitions.map((d) => d.key));

  const plan = { created: [], updated: [], unchanged: [], retired: [], restored: [] };
  const todo = [];

  for (const def of definitions) {
    const hash = hashDefinition(def);
    const current = existing.get(def.key);
    if (!current) {
      plan.created.push(def.key);
      todo.push({ kind: 'create', def, hash });
    } else if (current.definitionHash === hash && !current.retired) {
      plan.unchanged.push(def.key);
    } else {
      const { changes, breaking } = diffDefinitions(current.definition, def);
      plan.updated.push({ key: def.key, from: current.version, to: current.version + 1, breaking, changes });
      if (current.retired) plan.restored.push(def.key);
      todo.push({ kind: 'update', def, hash, current, changes, breaking });
    }
  }
  for (const [key, t] of existing) if (!inCode.has(key) && !t.retired) plan.retired.push(key);

  const blockers = plan.updated.filter((u) => u.breaking);
  if (blockers.length && !allowBreaking && !dryRun) {
    throw AppError.conflict(
      'Breaking content type changes need --allow-breaking and a data migration',
      blockers.flatMap((b) => b.changes.filter((c) => c.breaking).map((c) => ({ path: `${b.key}.${c.path}`, message: c.message }))),
    );
  }
  if (dryRun) return { dryRun: true, ...plan };

  for (const item of todo) {
    const { def, hash } = item;
    const version = item.kind === 'create' ? 1 : item.current.version + 1;
    const changes = item.kind === 'create' ? [] : item.changes;
    const breaking = item.kind === 'create' ? false : item.breaking;

    try {
      await ContentTypeVersion.create({ key: def.key, version, definition: structuredClone(def), definitionHash: hash, changes, breaking });
    } catch (err) {
      if (!isDup(err)) throw err;
      // Snapshot already claimed: only continue if it is this exact definition (healing an interrupted run).
      const claimed = await ContentTypeVersion.findOne({ key: def.key, version }).lean();
      if (claimed?.definitionHash !== hash) throw AppError.conflict(`Another deploy is syncing "${def.key}". Retry.`);
    }

    const summary = changes.map((c) => c.message).slice(0, 50);
    const set = { name: def.name, pluralName: def.pluralName, definition: structuredClone(def), definitionHash: hash, version, syncedAt: new Date(), retired: false, retiredAt: null, lastChange: { summary, breaking, at: new Date() } };
    if (item.kind === 'create') {
      try {
        await ContentType.create({ key: def.key, enabled: def.enabled, ...set });
      } catch (err) {
        if (!isDup(err)) throw err; // healed: a previous run already inserted it
      }
    } else {
      const r = await ContentType.updateOne({ key: def.key, version: item.current.version }, { $set: set });
      if (!r.matchedCount) throw AppError.conflict(`"${def.key}" changed during sync. Retry.`);
    }
    await audit.record({
      actor, action: item.kind === 'create' ? AUDIT.CONTENT_TYPE_CREATED : AUDIT.CONTENT_TYPE_UPDATED,
      targetType: 'content-type', targetId: def.key,
      metadata: { version, breaking, changes: summary, source: 'deploy-sync' }, ctx,
    });
    logger.info({ type: def.key, version, breaking }, 'Content type synced');
  }

  for (const key of plan.retired) {
    await ContentType.updateOne({ key }, { $set: { retired: true, enabled: false, retiredAt: new Date(), syncedAt: new Date() } });
    await audit.record({ actor, action: AUDIT.CONTENT_TYPE_RETIRED, targetType: 'content-type', targetId: key, metadata: { source: 'deploy-sync' }, ctx });
  }

  invalidate();
  return { dryRun: false, ...plan };
}

/** Keys whose code definition differs from the database registry (run at boot to warn about a missed sync). */
export async function detectDrift(definitions) {
  const stored = new Map((await ContentType.find({}, 'key definitionHash retired').lean()).map((t) => [t.key, t]));
  const drift = definitions.filter((d) => stored.get(d.key)?.definitionHash !== hashDefinition(d)).map((d) => d.key);
  const missingFromCode = [...stored.values()].filter((t) => !t.retired && !definitions.some((d) => d.key === t.key)).map((t) => t.key);
  return { drift, missingFromCode };
}
