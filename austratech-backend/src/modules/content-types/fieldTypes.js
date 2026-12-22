import { z } from 'zod';
import { objectId } from '../../utils/schemas.js';
import { checkRichText } from './richtext.js';

/**
 * Field-type catalogue. Each entry has:
 *   config  - Zod shape of the type-specific settings allowed in a definition (strict: typos are rejected)
 *   build   - (field, ctx) => Zod schema for ONE present, non-empty value
 *   traits  - what the type may do (indexing, uniqueness, search) and how it stores data
 * Adding a field type = one entry here + a form widget in the admin app. No other CMS code changes.
 */

const int = z.number().int();
const optionSchema = z.object({ value: z.string().trim().min(1).max(60), label: z.string().trim().min(1).max(80) }).strict();
const options = z
  .array(optionSchema)
  .min(1)
  .max(100)
  .refine((o) => new Set(o.map((x) => x.value)).size === o.length, 'Option values must be unique');
const arrayLimits = { minItems: int.min(0).max(100).optional(), maxItems: int.min(1).max(100).optional() };
const typeKey = z.string().regex(/^[a-z][a-z0-9-]{1,48}$/);

const imageRules = z
  .object({
    aspectRatio: z.string().regex(/^\d{1,4}:\d{1,4}$/, 'Use W:H, e.g. 16:9').optional(),
    minWidth: int.min(1).max(10000).optional(),
    minHeight: int.min(1).max(10000).optional(),
  })
  .strict();

export const FIELD_TYPES = {
  text: {
    config: {
      minLength: int.min(0).max(10000).optional(),
      maxLength: int.min(1).max(10000).default(255),
      pattern: z.string().max(200).optional(),
      multiline: z.boolean().default(false),
    },
    traits: { indexable: true, uniqueable: true, searchable: true },
    build: (f, { strict }) => {
      let s = z.string().trim().max(f.maxLength);
      if (strict && f.minLength) s = s.min(f.minLength);
      if (f.pattern) s = s.regex(new RegExp(f.pattern), 'Invalid format');
      return s;
    },
  },

  richtext: {
    config: { allowImages: z.boolean().default(false), maxBytes: int.min(1000).max(1_000_000).default(200_000) },
    traits: { searchable: true },
    build: (f) =>
      z.custom((v) => v && typeof v === 'object').superRefine((v, ctx) => {
        for (const message of checkRichText(v, { allowImages: f.allowImages, maxBytes: f.maxBytes })) ctx.addIssue({ code: 'custom', message });
      }),
  },

  number: {
    config: { integer: z.boolean().default(false), min: z.number().optional(), max: z.number().optional() },
    traits: { indexable: true, uniqueable: true },
    build: (f) => {
      let s = f.integer ? z.number().int() : z.number();
      if (f.min !== undefined) s = s.min(f.min);
      if (f.max !== undefined) s = s.max(f.max);
      return s;
    },
  },

  boolean: { config: {}, traits: { indexable: true }, build: () => z.boolean() },

  date: {
    config: { min: z.iso.date().optional(), max: z.iso.date().optional() },
    traits: { indexable: true },
    build: (f) =>
      z.iso.date().superRefine((v, ctx) => {
        if (f.min && v < f.min) ctx.addIssue({ code: 'custom', message: `Must be on or after ${f.min}` });
        if (f.max && v > f.max) ctx.addIssue({ code: 'custom', message: `Must be on or before ${f.max}` });
      }),
  },

  datetime: {
    config: { min: z.iso.datetime({ offset: true }).optional(), max: z.iso.datetime({ offset: true }).optional() },
    traits: { indexable: true },
    build: (f) =>
      z
        .union([z.date(), z.iso.datetime({ offset: true })])
        .transform((v) => (v instanceof Date ? v : new Date(v)))
        .superRefine((d, ctx) => {
          if (Number.isNaN(d.getTime())) return ctx.addIssue({ code: 'custom', message: 'Invalid date' });
          if (f.min && d < new Date(f.min)) ctx.addIssue({ code: 'custom', message: 'Too early' });
          if (f.max && d > new Date(f.max)) ctx.addIssue({ code: 'custom', message: 'Too late' });
        }),
  },

  url: {
    config: { allowRelative: z.boolean().default(false) },
    traits: { indexable: true, uniqueable: true },
    build: (f) =>
      z.string().trim().max(2048).superRefine((v, ctx) => {
        if (f.allowRelative && /^\/(?!\/)[^\s\\]*$/.test(v)) return;
        try {
          const u = new URL(v);
          if (!['http:', 'https:'].includes(u.protocol) || /\s/.test(v)) throw new Error('bad');
        } catch {
          ctx.addIssue({ code: 'custom', message: f.allowRelative ? 'Must be an http(s) URL or a /relative path' : 'Must be an http(s) URL' });
        }
      }),
  },

  email: { config: {}, traits: { indexable: true, uniqueable: true }, build: () => z.email().max(254) },

  select: {
    config: { options },
    traits: { indexable: true, uniqueable: true },
    build: (f) => {
      const allowed = new Set(f.options.map((o) => o.value));
      return z.string().refine((v) => allowed.has(v), 'Not an allowed option');
    },
  },

  multiselect: {
    config: { options, ...arrayLimits },
    traits: { indexable: true },
    build: (f, { strict }) => {
      const allowed = new Set(f.options.map((o) => o.value));
      let s = z.array(z.string().refine((v) => allowed.has(v), 'Not an allowed option')).max(f.maxItems ?? 100);
      if (strict && f.minItems) s = s.min(f.minItems);
      return s.refine((a) => new Set(a).size === a.length, 'Duplicate selections');
    },
  },

  image: {
    config: { multiple: z.boolean().default(false), rules: imageRules.optional(), ...arrayLimits },
    traits: { media: 'image' },
    build: (f, ctx) => idOrIds(f, ctx),
  },
  file: {
    config: { multiple: z.boolean().default(false), ...arrayLimits },
    traits: { media: 'file' },
    build: (f, ctx) => idOrIds(f, ctx),
  },

  reference: {
    config: { to: typeKey, multiple: z.boolean().default(false), ...arrayLimits },
    traits: { indexable: true, uniqueable: true, relation: 'entry' },
    build: (f, ctx) => idOrIds(f, ctx),
  },
  taxonomy: {
    config: { taxonomy: typeKey, multiple: z.boolean().default(true), ...arrayLimits },
    traits: { indexable: true, relation: 'term' },
    build: (f, ctx) => idOrIds(f, ctx),
  },

  group: {
    // `fields` is validated in definition.schema.js (leaf fields only, so groups cannot nest)
    config: { repeatable: z.boolean().default(true), ...arrayLimits },
    traits: {},
    build: (f, ctx) => ctx.compileGroup(f),
  },

  json: {
    config: {
      justification: z.string().trim().min(10).max(300), // requirement: "structured JSON only where justified"
      maxBytes: int.min(100).max(100_000).default(20_000),
    },
    traits: {},
    build: (f) =>
      z.custom((v) => v !== undefined).superRefine((v, ctx) => {
        const bad = checkJsonSafe(v, f.maxBytes);
        if (bad) ctx.addIssue({ code: 'custom', message: bad });
      }),
  },
};

function idOrIds(f, { strict }) {
  if (!f.multiple) return objectId;
  let s = z.array(objectId).max(f.maxItems ?? 100);
  if (strict && f.minItems) s = s.min(f.minItems);
  return s.refine((a) => new Set(a.map((x) => x.toLowerCase())).size === a.length, 'Duplicate items');
}

/** JSON must be plain, size-limited and free of Mongo operator keys ($...) and dotted keys. */
function checkJsonSafe(value, maxBytes) {
  let size;
  try {
    size = Buffer.byteLength(JSON.stringify(value));
  } catch {
    return 'Not valid JSON';
  }
  if (size > maxBytes) return `JSON exceeds ${maxBytes} bytes`;
  const walk = (v, depth) => {
    if (depth > 10) return 'JSON nested too deeply';
    if (Array.isArray(v)) return v.map((x) => walk(x, depth + 1)).find(Boolean);
    if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) {
        if (k.startsWith('$') || k.includes('.') || k === '__proto__') return `Key "${k}" is not allowed`;
        const r = walk(x, depth + 1);
        if (r) return r;
      }
    }
  };
  return walk(value, 0);
}

export const FIELD_TYPE_KEYS = Object.keys(FIELD_TYPES);

/** Public catalogue for GET /admin/content-types/field-types (developer reference + admin UI widgets). */
export const describeFieldTypes = () =>
  FIELD_TYPE_KEYS.map((type) => ({ type, config: Object.keys(FIELD_TYPES[type].config), ...FIELD_TYPES[type].traits }));
