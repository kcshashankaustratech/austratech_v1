import { z } from 'zod';
import { FIELD_TYPES, FIELD_TYPE_KEYS } from './fieldTypes.js';

export const TYPE_KEY = /^[a-z][a-z0-9-]{1,48}$/;
export const FIELD_KEY = /^[a-z][a-zA-Z0-9]{0,39}$/;
// Would collide with sub-routes of /admin/content-types
export const RESERVED_TYPE_KEYS = new Set(['field-types', 'versions', 'drift', 'sync']);
export const CORE_COLUMNS = ['status', 'author', 'createdAt', 'updatedAt', 'publishedAt'];
export const RESERVED_FIELD_KEYS = new Set([
  'id', '_id', 'type', 'typeVersion', 'status', 'slug', 'data', 'author', 'createdBy', 'updatedBy',
  'createdAt', 'updatedAt', 'publishedAt', 'version', 'constructor', 'prototype', 'hasOwnProperty',
]);

const fieldKey = z.string().regex(FIELD_KEY, 'Use camelCase letters/digits, starting with a letter (max 40)');

const visibleWhen = z
  .strictObject({
    field: fieldKey,
    equals: z.union([z.string(), z.number(), z.boolean()]).optional(),
    in: z.array(z.union([z.string(), z.number()])).min(1).max(50).optional(),
    notEmpty: z.boolean().optional(),
  })
  .refine((v) => [v.equals !== undefined, v.in !== undefined, v.notEmpty !== undefined].filter(Boolean).length === 1, 'Use exactly one of equals, in, notEmpty');

const base = {
  key: fieldKey,
  label: z.string().trim().min(1).max(80),
  helpText: z.string().trim().max(300).optional(),
  required: z.boolean().default(false),
  /** Exposed by the public API. Private by default; group children inherit the group's value. */
  public: z.boolean().optional(),
  indexed: z.boolean().default(false),
  unique: z.boolean().default(false),
  searchable: z.boolean().default(false),
  visibleWhen: visibleWhen.optional(),
  deprecated: z.boolean().default(false),
  default: z.unknown().optional(),
};

const withRanges = (s) =>
  s.superRefine((f, ctx) => {
    const bad = (path, message) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (f.minLength !== undefined && f.maxLength !== undefined && f.minLength > f.maxLength) bad('minLength', 'minLength cannot exceed maxLength');
    if (f.minItems !== undefined && f.maxItems !== undefined && f.minItems > f.maxItems) bad('minItems', 'minItems cannot exceed maxItems');
    if (f.min !== undefined && f.max !== undefined && f.min > f.max) bad('min', 'min cannot exceed max');
    if (f.pattern) {
      try { new RegExp(f.pattern); } catch { bad('pattern', 'Invalid regular expression'); }
    }
  });

const fieldOf = (type, extra = {}) => withRanges(z.strictObject({ type: z.literal(type), ...base, ...FIELD_TYPES[type].config, ...extra }));

const leafTypes = FIELD_TYPE_KEYS.filter((t) => t !== 'group');

/**
 * Picks the schema by `type` so errors point at the real problem instead of "invalid union".
 * (Refined objects cannot sit in a discriminatedUnion, hence the explicit dispatch.)
 */
const dispatch = (schemas) =>
  z.any().transform((v, ctx) => {
    const schema = v && typeof v === 'object' ? schemas[v.type] : undefined;
    if (!schema) {
      ctx.issues.push({ code: 'custom', input: v, message: `Unknown field type "${v?.type}". Allowed: ${Object.keys(schemas).join(', ')}` });
      return z.NEVER;
    }
    const r = schema.safeParse(v);
    if (!r.success) {
      for (const i of r.error.issues) ctx.issues.push({ code: 'custom', input: v, message: i.message, path: i.path });
      return z.NEVER;
    }
    return r.data;
  });

const leafSchemas = Object.fromEntries(leafTypes.map((t) => [t, fieldOf(t)]));
const leafField = dispatch(leafSchemas);
const groupSchema = fieldOf('group', { fields: z.array(leafField).min(1).max(30) });
const anyField = dispatch({ ...leafSchemas, group: groupSchema });

const presentation = z.strictObject({
  listTemplate: z.string().max(60).nullable().default(null),
  detailTemplate: z.string().max(60).nullable().default(null),
  publicRoute: z.string().regex(/^\/[a-z0-9\-/]*$/).max(100).nullable().default(null),
  publicApi: z.boolean().default(true),
  sitemap: z.boolean().default(true),
});

export const contentTypeSchema = z
  .strictObject({
    key: z.string().regex(TYPE_KEY, 'Use lowercase letters, digits and hyphens (2-49 chars)'),
    name: z.string().trim().min(1).max(80),
    pluralName: z.string().trim().min(1).max(80),
    description: z.string().trim().max(300).default(''),
    icon: z.string().max(40).optional(),
    titleField: fieldKey,
    slug: z.union([z.literal(false), z.strictObject({ source: fieldKey.optional(), maxLength: z.number().int().min(10).max(200).default(80) })]).prefault({}),
    fields: z.array(anyField).min(1).max(60),
    listColumns: z.array(z.string()).max(8).optional(),
    defaultSort: z.strictObject({ field: z.string(), direction: z.enum(['asc', 'desc']).default('desc') }).prefault({ field: 'updatedAt' }),
    workflow: z.strictObject({ requireApproval: z.boolean().default(true) }).prefault({}),
    presentation: presentation.prefault({}),
    enabled: z.boolean().default(true),
  })
  .superRefine((def, ctx) => {
    const issue = (path, message) => ctx.addIssue({ code: 'custom', path, message });
    const byKey = new Map();
    if (RESERVED_TYPE_KEYS.has(def.key)) issue(['key'], `"${def.key}" is reserved`);

    def.fields.forEach((f, i) => {
      if (byKey.has(f.key)) issue(['fields', i, 'key'], `Duplicate field key "${f.key}"`);
      if (RESERVED_FIELD_KEYS.has(f.key)) issue(['fields', i, 'key'], `"${f.key}" is reserved`);
      byKey.set(f.key, { f, i });
    });

    def.fields.forEach((f, i) => {
      const at = (k, m) => issue(['fields', i, k], m);
      const t = FIELD_TYPES[f.type].traits;
      if (f.indexed && !t.indexable) at('indexed', `${f.type} fields cannot be indexed`);
      if (f.unique && !t.uniqueable) at('unique', `${f.type} fields cannot be unique`);
      if (f.unique && f.multiple) at('unique', 'Multi-value fields cannot be unique');
      if (f.searchable && !t.searchable) at('searchable', `${f.type} fields cannot be searchable`);
      if (f.visibleWhen) {
        const ref = byKey.get(f.visibleWhen.field);
        if (!ref) at('visibleWhen', `Unknown field "${f.visibleWhen.field}"`);
        else if (ref.i >= i) at('visibleWhen', 'Must depend on a field defined earlier in the list');
      }
      if (f.type === 'group') {
        const seen = new Set();
        f.fields.forEach((c, j) => {
          const cat = (k, m) => issue(['fields', i, 'fields', j, k], m);
          if (seen.has(c.key)) cat('key', `Duplicate field key "${c.key}" in group`);
          seen.add(c.key);
          if (c.indexed || c.unique || c.searchable) cat('indexed', 'Fields inside a group cannot be indexed, unique or searchable');
          if (c.visibleWhen && ![...seen].slice(0, -1).includes(c.visibleWhen.field)) cat('visibleWhen', 'Must depend on an earlier field in the same group');
        });
      }
    });

    const title = byKey.get(def.titleField)?.f;
    if (!title) issue(['titleField'], `Unknown field "${def.titleField}"`);
    else if (title.type !== 'text' || !title.required) issue(['titleField'], 'The title field must be a required text field');

    if (def.slug) {
      const src = byKey.get(def.slug.source ?? def.titleField)?.f;
      if (!src || src.type !== 'text') issue(['slug', 'source'], 'Slug source must be a text field');
    }

    const columns = new Set([...CORE_COLUMNS, ...byKey.keys()]);
    (def.listColumns ?? []).forEach((c, i) => {
      if (!columns.has(c)) issue(['listColumns', i], `Unknown column "${c}"`);
      const f = byKey.get(c)?.f;
      if (f && ['group', 'richtext', 'json'].includes(f.type)) issue(['listColumns', i], `${f.type} fields cannot be list columns`);
    });
    const sortable = new Set([...CORE_COLUMNS, ...def.fields.filter((f) => f.indexed).map((f) => f.key)]);
    if (!sortable.has(def.defaultSort.field)) issue(['defaultSort', 'field'], 'Sort field must be a core column or an indexed field');

    const { detailTemplate, publicRoute } = def.presentation;
    // Section-only types (testimonials, partners) have a list template but no pages of their own.
    if (detailTemplate && !publicRoute) issue(['presentation', 'publicRoute'], 'A public route is required for a detail template');
    if (detailTemplate && !def.slug) issue(['slug'], 'Types with detail pages need a slug');
  });

export const FIELD_SCHEMA_FOR_DOCS = anyField;
