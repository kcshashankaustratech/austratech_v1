import { z } from 'zod';
import { FIELD_TYPES } from './fieldTypes.js';
import { richTextMediaIds } from './richtext.js';

/**
 * Turns a stored content-type definition into a runtime validator for entry data.
 *   mode 'draft'   - saving a work in progress: formats are enforced, "required" and minimum counts are not
 *   mode 'publish' - submit/approve/publish: required fields (that are visible) and minimums are enforced
 * The server is the only authority: the admin form uses the same definition for UX but never replaces this.
 */

export function isEmpty(v) {
  if (v === undefined || v === null) return true;
  if (typeof v === 'string') return v.trim() === '';
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === 'object' && v.type === 'doc') {
    return !(v.content ?? []).some((n) => n.type !== 'paragraph' || (n.content ?? []).length > 0);
  }
  return false;
}

function isVisible(field, values, hidden) {
  const w = field.visibleWhen;
  if (!w) return true;
  if (hidden.has(w.field)) return false;
  const v = values[w.field];
  if (w.equals !== undefined) return v === w.equals;
  if (w.in !== undefined) return Array.isArray(v) ? v.some((x) => w.in.includes(x)) : w.in.includes(v);
  return !isEmpty(v) === w.notEmpty;
}

function compileFields(fields, mode) {
  const strict = mode === 'publish';
  const compileGroup = (group) => {
    const inner = compileFields(group.fields, mode);
    return z.any().transform((value, ctx) => {
      const fail = (path, message) => ctx.issues.push({ code: 'custom', input: value, message, path });
      const run = (item, prefix) => {
        const r = inner.run(item, { unknown: 'reject' });
        r.issues.forEach((i) => fail([...prefix, ...i.path], i.message));
        return r.data;
      };
      if (!group.repeatable) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) { fail([], 'Must be an object'); return z.NEVER; }
        return run(value, []);
      }
      if (!Array.isArray(value)) { fail([], 'Must be a list'); return z.NEVER; }
      if (value.length > (group.maxItems ?? 100)) fail([], `At most ${group.maxItems ?? 100} items`);
      if (strict && group.minItems && value.length < group.minItems) fail([], `At least ${group.minItems} items`);
      return value.map((item, i) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) { fail([i], 'Must be an object'); return {}; }
        return run(item, [i]);
      });
    });
  };

  const entries = fields.map((f) => ({ f, schema: FIELD_TYPES[f.type].build(f, { strict, compileGroup }) }));
  const known = new Set(fields.map((f) => f.key));

  /** @returns {{data: object, issues: {path: (string|number)[], message: string}[]}} */
  function run(input, { unknown = 'reject' } = {}) {
    const issues = [];
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      return { data: {}, issues: [{ path: [], message: 'Must be an object' }] };
    }
    for (const k of Object.keys(input)) {
      if (!known.has(k) && unknown === 'reject') issues.push({ path: [k], message: 'Unknown field' });
    }

    const values = {};
    for (const { f } of entries) values[f.key] = input[f.key] === undefined ? f.default : input[f.key];

    const hidden = new Set();
    const data = {};
    for (const { f, schema } of entries) {
      if (!isVisible(f, values, hidden)) { hidden.add(f.key); continue; }
      const value = values[f.key];
      if (isEmpty(value)) {
        if (f.required && strict) issues.push({ path: [f.key], message: 'This field is required' });
        continue;
      }
      const r = schema.safeParse(value);
      if (r.success) data[f.key] = r.data;
      else r.error.issues.forEach((i) => issues.push({ path: [f.key, ...i.path], message: i.message }));
    }
    return { data, issues };
  }

  return { run };
}

/**
 * @param {object} definition normalised content-type definition
 * @param {{mode?: 'draft'|'publish'}} opts
 */
export function compileEntryValidator(definition, { mode = 'publish' } = {}) {
  const compiled = compileFields(definition.fields, mode);
  return {
    mode,
    /**
     * @param {unknown} data
     * @param {{unknown?: 'reject'|'strip'}} opts 'strip' is for re-reading stored data after a field was retired
     * @returns {{success: true, data: object} | {success: false, issues: {path: string, message: string}[]}}
     */
    validate(data, opts) {
      const { data: out, issues } = compiled.run(data, opts);
      if (issues.length) return { success: false, issues: issues.map((i) => ({ path: i.path.join('.'), message: i.message })) };
      return { success: true, data: out };
    },
  };
}

/** Every outgoing relationship in an entry, so the engine can verify the targets exist (and are usable). */
export function collectReferences(definition, data) {
  const refs = [];
  const visit = (f, value, path) => {
    if (isEmpty(value)) return;
    const ids = Array.isArray(value) ? value : [value];
    const t = FIELD_TYPES[f.type].traits;
    if (f.type === 'reference') refs.push({ path, kind: 'entry', target: f.to, ids });
    else if (f.type === 'taxonomy') refs.push({ path, kind: 'term', target: f.taxonomy, ids });
    else if (t.media) refs.push({ path, kind: 'media', target: t.media, ids, rules: f.rules });
    else if (f.type === 'richtext') {
      const media = richTextMediaIds(value);
      if (media.length) refs.push({ path, kind: 'media', target: 'image', ids: media });
    } else if (f.type === 'group') {
      (Array.isArray(value) ? value : [value]).forEach((item, i) =>
        f.fields.forEach((c) => visit(c, item?.[c.key], f.repeatable ? `${path}.${i}.${c.key}` : `${path}.${c.key}`)),
      );
    }
  };
  for (const f of definition.fields) visit(f, data?.[f.key], f.key);
  return refs;
}

/** Only fields flagged `public` leave the server through the public API. Everything else stays internal. */
export function toPublicData(definition, data) {
  const out = {};
  for (const f of definition.fields) {
    if (!f.public || data?.[f.key] === undefined) continue;
    if (f.type !== 'group') { out[f.key] = data[f.key]; continue; }
    const pick = (item) => Object.fromEntries(f.fields.filter((c) => c.public && item?.[c.key] !== undefined).map((c) => [c.key, item[c.key]]));
    out[f.key] = f.repeatable ? data[f.key].map(pick) : pick(data[f.key]);
  }
  return out;
}

/** Mongo index specs for content_entries (Step 4 / migrations). Partial on `type` so each type has its own index. */
export function getIndexSpecs(definition) {
  return definition.fields
    .filter((f) => f.indexed || f.unique)
    .map((f) => {
      const path = `data.${f.key}`;
      return {
        key: { [path]: 1 },
        options: {
          name: `ct_${definition.key}_${f.key}`,
          unique: f.unique,
          partialFilterExpression: { type: definition.key, [path]: { $exists: true } },
        },
      };
    });
}

export const getSearchFields = (definition) => definition.fields.filter((f) => f.searchable).map((f) => f.key);
