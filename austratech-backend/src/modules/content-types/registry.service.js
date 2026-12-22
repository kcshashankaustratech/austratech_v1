import { AppError } from '../../core/AppError.js';
import * as audit from '../audit/audit.service.js';
import { AUDIT } from '../audit/audit.actions.js';
import { ContentType } from './contentType.model.js';
import { compileEntryValidator } from './validatorBuilder.js';
import { publiclyAvailable } from './availability.js';

export { publiclyAvailable };

/**
 * Read side of the registry. Definitions live in MongoDB (synced from code), are cached in
 * memory for a short time, and compiled validators are cached per type version and mode.
 * Writes (sync, enable/disable) call invalidate(); other instances pick changes up within TTL_MS.
 */
const TTL_MS = 30_000;
let cache = null; // { at, byKey: Map }
const validators = new Map();

export const invalidate = () => { cache = null; };

const shape = (doc) => {
  const t = { key: doc.key, version: doc.version, enabled: doc.enabled, retired: doc.retired, definition: doc.definition, definitionHash: doc.definitionHash, syncedAt: doc.syncedAt, lastChange: doc.lastChange };
  return { ...t, publiclyAvailable: publiclyAvailable(t) };
};

async function load() {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.byKey;
  const docs = await ContentType.find().lean();
  cache = { at: Date.now(), byKey: new Map(docs.map((d) => [d.key, shape(d)])) };
  return cache.byKey;
}

/** @returns all registered types, newest definitions first by name. Includes disabled/retired ones. */
export async function listTypes() {
  return [...(await load()).values()].sort((a, b) => a.definition.name.localeCompare(b.definition.name));
}

export async function findType(key) {
  return (await load()).get(key) ?? null;
}

/** Throws 404 for unknown types, and for disabled/retired ones unless allowInactive. */
export async function getType(key, { allowInactive = false } = {}) {
  const type = await findType(key);
  if (!type || (!allowInactive && (!type.enabled || type.retired))) throw AppError.notFound('Content type not found');
  return type;
}

/** Cached compiled validator for a type's current version. */
export async function getValidator(key, mode = 'publish') {
  const type = await getType(key);
  const id = `${key}@${type.version}:${type.definitionHash.slice(0, 12)}:${mode}`;
  if (!validators.has(id)) validators.set(id, compileEntryValidator(type.definition, { mode }));
  return validators.get(id);
}

/** Used by role management so permissions can only name real content types (or '*'). */
export async function assertTypeKeysExist(keys) {
  const known = await load();
  const unknown = [...new Set(keys)].filter((k) => k !== '*' && !known.has(k));
  if (unknown.length) {
    throw AppError.validation('Unknown content types in permissions', unknown.map((k) => ({ path: 'contentPermissions', message: `Unknown content type "${k}"` })));
  }
}

export async function setEnabled(key, enabled, actor, ctx) {
  const existing = await findType(key);
  if (!existing) throw AppError.notFound('Content type not found');
  if (existing.retired && enabled) throw AppError.conflict('A retired content type cannot be enabled. Restore its definition in code and sync first.');
  if (existing.enabled === enabled) return existing;
  await ContentType.updateOne({ key }, { $set: { enabled } });
  invalidate();
  await audit.record({
    actor, action: enabled ? AUDIT.CONTENT_TYPE_ENABLED : AUDIT.CONTENT_TYPE_DISABLED,
    targetType: 'content-type', targetId: key, metadata: { version: existing.version }, ctx,
  });
  return findType(key);
}
