import { toPublicData } from '../content-types/validatorBuilder.js';

/** Plain text of a rich-text document (for search). */
export function richTextToPlain(doc) {
  const out = [];
  const walk = (n) => {
    if (!n) return;
    if (n.type === 'text' && n.text) out.push(n.text);
    (n.content ?? []).forEach(walk);
    if (['paragraph', 'heading', 'listItem', 'blockquote'].includes(n.type)) out.push(' ');
  };
  walk(doc);
  return out.join('').replace(/\s+/g, ' ').trim();
}

/** Lower-cased text of every `searchable` field, stored on the entry so list search is one regex. */
export function buildSearchText(definition, data) {
  const parts = [];
  for (const f of definition.fields) {
    if (!f.searchable) continue;
    const v = data?.[f.key];
    if (v == null) continue;
    parts.push(f.type === 'richtext' ? richTextToPlain(v) : String(v));
  }
  return parts.join(' ').toLowerCase().slice(0, 20000);
}

const idOf = (v) => (v && typeof v === 'object' && v._id ? String(v._id) : v ? String(v) : null);
const person = (u) => (u && typeof u === 'object' && u.name ? { id: idOf(u), name: u.name } : u ? { id: idOf(u) } : null);

/** Values for list screens: only the type's listColumns, never rich text blobs. */
function listData(definition, data) {
  const out = {};
  for (const c of definition.listColumns ?? []) {
    const f = definition.fields.find((x) => x.key === c);
    if (f && data?.[c] !== undefined) out[c] = data[c];
  }
  return out;
}

/**
 * Admin representation. `allowedActions` tells the UI which buttons to show; the server re-checks on every call.
 * @param {{summary?: boolean, allowedActions?: string[]}} opts
 */
export function toAdmin(entry, definition, { summary = false, allowedActions } = {}) {
  const e = typeof entry.toObject === 'function' ? entry.toObject() : entry;
  const live = e.live ?? null;
  return {
    id: String(e._id),
    type: e.type,
    typeVersion: e.typeVersion,
    slug: e.slug ?? null,
    status: e.status,
    version: e.version,
    data: summary ? listData(definition, e.data) : e.data,
    author: person(e.author),
    updatedBy: person(e.updatedBy),
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
    publishedAt: e.publishedAt ?? null,
    isLive: !!live,
    liveVersion: live?.version ?? null,
    liveSlug: live?.slug ?? null,
    hasUnpublishedChanges: !!live && live.version !== e.version,
    reviewNote: e.reviewNote ?? null,
    ...(allowedActions && { allowedActions }),
  };
}

/**
 * Public representation (also reused by preview and, in Step 6, the public API).
 * Only fields flagged `public` leave the server. Reference/media/term fields are ids here; Step 6 expands them.
 * @param {'live'|'working'} source
 */
export function toPublic(definition, entry, source = 'live') {
  const e = typeof entry.toObject === 'function' ? entry.toObject() : entry;
  const src = source === 'live' ? e.live : { slug: e.slug, data: e.data };
  if (!src) return null;
  return {
    id: String(e._id),
    type: e.type,
    slug: src.slug ?? null,
    publishedAt: e.publishedAt ?? null,
    updatedAt: source === 'live' ? src.publishedAt : e.updatedAt,
    data: toPublicData(definition, src.data),
  };
}

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Field-level comparison of two data objects, in the definition's field order. */
export function diffData(definition, before, after) {
  const changes = [];
  for (const f of definition.fields) {
    if (!same(before?.[f.key], after?.[f.key])) changes.push({ field: f.key, label: f.label, before: before?.[f.key] ?? null, after: after?.[f.key] ?? null });
  }
  return changes;
}

export const dataEquals = same;
