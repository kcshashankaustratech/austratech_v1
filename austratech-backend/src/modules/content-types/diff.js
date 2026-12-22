import { createHash } from 'node:crypto';

/** Deterministic JSON (sorted keys) so the same definition always hashes the same. */
export function canonicalize(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).filter((k) => value[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonicalize(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** `enabled` is runtime state (toggled in the admin), not part of the schema, so it is excluded. */
export function hashDefinition(def) {
  const { enabled: _enabled, ...rest } = def;
  return createHash('sha256').update(canonicalize(rest)).digest('hex');
}

// Config changes that can make already-stored data invalid.
const TIGHTENING = {
  required: (a, b) => !a && b,
  unique: (a, b) => !a && b,
  integer: (a, b) => !a && b,
  multiple: (a, b) => a && !b,
  allowImages: (a, b) => a && !b,
  minLength: (a, b) => (b ?? 0) > (a ?? 0),
  minItems: (a, b) => (b ?? 0) > (a ?? 0),
  min: (a, b) => b !== undefined && (a === undefined || b > a),
  maxLength: (a, b) => b < a,
  maxItems: (a, b) => b !== undefined && (a === undefined || b < a),
  max: (a, b) => b !== undefined && (a === undefined || b < a),
  maxBytes: (a, b) => b < a,
  pattern: (a, b) => b !== undefined && b !== a,
  to: (a, b) => a !== b,
  taxonomy: (a, b) => a !== b,
};
const eq = (a, b) => canonicalize(a) === canonicalize(b);

function diffFields(prev, next, prefix, out) {
  const before = new Map(prev.map((f) => [f.key, f]));
  const after = new Map(next.map((f) => [f.key, f]));

  for (const [key, f] of before) {
    if (!after.has(key)) {
      out.push({ kind: 'field.removed', path: prefix + key, breaking: true, message: `Field "${prefix}${key}" removed. Mark it deprecated instead, or migrate data first.` });
    } else {
      const n = after.get(key);
      const path = prefix + key;
      if (f.type !== n.type) {
        out.push({ kind: 'field.type', path, breaking: true, message: `Field "${path}" changed type ${f.type} -> ${n.type}` });
        continue;
      }
      for (const prop of new Set([...Object.keys(f), ...Object.keys(n)])) {
        if (prop === 'fields' || eq(f[prop], n[prop])) continue;
        if (prop === 'options') {
          const gone = f.options.filter((o) => !n.options.some((x) => x.value === o.value)).map((o) => o.value);
          out.push(
            gone.length
              ? { kind: 'field.options', path, breaking: true, message: `Field "${path}": options removed (${gone.join(', ')})` }
              : { kind: 'field.options', path, breaking: false, message: `Field "${path}": options changed` },
          );
          continue;
        }
        const breaking = TIGHTENING[prop]?.(f[prop], n[prop]) ?? false;
        out.push({ kind: 'field.config', path, breaking, message: `Field "${path}": ${prop} ${JSON.stringify(f[prop])} -> ${JSON.stringify(n[prop])}` });
      }
      if (f.type === 'group') diffFields(f.fields, n.fields, `${path}.`, out);
    }
  }
  for (const [key, n] of after) {
    if (before.has(key)) continue;
    const path = prefix + key;
    const breaking = n.required && n.default === undefined && !n.visibleWhen;
    out.push({
      kind: 'field.added', path, breaking,
      message: breaking ? `Required field "${path}" added without a default: existing entries become invalid` : `Field "${path}" added`,
    });
  }
}

/**
 * Compares two normalised definitions.
 * "breaking" means data already stored may no longer validate (field removed/retyped, option removed,
 * constraint tightened, required field added without a default). Breaking changes need an explicit
 * `--allow-breaking` at deploy time plus a data migration (see migrations/).
 */
export function diffDefinitions(prev, next) {
  const changes = [];
  const sameAsPrev = (k) => eq(prev[k], next[k]);

  if (prev.titleField !== next.titleField) changes.push({ kind: 'type.titleField', path: 'titleField', breaking: true, message: `titleField ${prev.titleField} -> ${next.titleField}` });
  for (const k of ['name', 'pluralName', 'description', 'icon', 'slug', 'listColumns', 'defaultSort', 'workflow', 'presentation']) {
    if (!sameAsPrev(k)) changes.push({ kind: `type.${k}`, path: k, breaking: false, message: `${k} changed` });
  }
  diffFields(prev.fields, next.fields, '', changes);
  return { changes, breaking: changes.some((c) => c.breaking) };
}
