import { AppError } from '../../core/AppError.js';
import { logger } from '../../core/logger.js';
import { withTransaction } from '../../db/transaction.js';
import { escapeRegex } from '../../utils/schemas.js';
import * as audit from '../audit/audit.service.js';
import { AUDIT } from '../audit/audit.actions.js';
import { compileEntryValidator } from '../content-types/validatorBuilder.js';
import { ContentEntry, ContentEntryVersion } from './contentEntry.model.js';
import { ACTIONS, ACTION_PERMISSION, assertTransition, planTransition } from './workflow.js';
import { SLUG_PATTERN, slugify, uniqueSlug } from './slug.js';
import { verifyReferences } from './references.js';
import { buildSearchText, dataEquals, diffData, toAdmin } from './serialize.js';
import { EVENTS, emit } from './events.js';
import { revalidate } from './revalidate.js';
import { signPreviewToken } from './preview.service.js';

/**
 * The generic content engine: one implementation of CRUD, slugs, revisions, workflow and preview that
 * every registered content type shares. Nothing here knows about "blog posts" or "services": behaviour
 * comes from the type definition (fields, slug, workflow, listColumns, defaultSort).
 *
 * `c` (context) = { user, access (AccessContext), ownOnly, audit } built by the controller from the request.
 * Permission to attempt an action is checked by route middleware; the checks here are the ones that depend
 * on the entry itself (ownership, state, slug rights).
 */

const CORE_SORT = new Set(['status', 'createdAt', 'updatedAt', 'publishedAt']);
const PUBLISH_MODE_ACTIONS = new Set(['submit', 'approve', 'publish']);

/* ------------------------------------------------------------------ helpers */

const validators = new Map();
function validatorFor(type, mode) {
  const id = `${type.key}:${type.definitionHash}:${mode}`;
  if (!validators.has(id)) validators.set(id, compileEntryValidator(type.definition, { mode }));
  return validators.get(id);
}

const stale = () => AppError.conflict('This entry was changed by someone else. Reload to see the latest version.', [{ path: 'version', message: 'Out of date' }]);
const notFound = () => AppError.notFound('Entry not found');
const titleOf = (def, data) => data?.[def.titleField];

function throwIssues(issues, prefix = 'data.') {
  if (issues.length) throw AppError.validation('Entry validation failed', issues.map((i) => ({ path: i.path ? `${prefix}${i.path}` : prefix.replace(/\.$/, ''), message: i.message })));
}

/** Unique-index violations become friendly 409s that name the field. */
function mapDuplicate(err) {
  if (err?.code !== 11000) return err;
  const keys = Object.keys(err.keyPattern ?? {});
  if (keys.includes('slug') || keys.includes('live.slug')) return AppError.conflict('That slug is already in use', [{ path: 'slug', message: 'Already in use' }]);
  const dataKey = keys.find((k) => k.startsWith('data.'));
  if (dataKey) return AppError.conflict('A value must be unique', [{ path: dataKey, message: 'This value is already used by another entry' }]);
  return err;
}

const withoutNulls = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== null && v !== undefined));

/** Must run before any merge or spread: guards against unknown (and prototype-polluting) keys. */
function assertKnownKeys(def, obj) {
  const known = new Set(def.fields.map((f) => f.key));
  const unknown = Object.keys(obj).filter((k) => !known.has(k));
  throwIssues(unknown.map((k) => ({ path: k, message: 'Unknown field' })));
}

function validateData(type, data, mode) {
  const r = validatorFor(type, mode).validate(data, { unknown: 'strip' });
  if (!r.success) throwIssues(r.issues);
  return r.data;
}

function assertTitle(def, data) {
  const t = titleOf(def, data);
  if (typeof t !== 'string' || !t.trim()) throwIssues([{ path: def.titleField, message: 'This field is required' }]);
}

const slugTaken = (typeKey, slug, excludeId, session) =>
  ContentEntry.exists({ type: typeKey, $or: [{ slug }, { 'live.slug': slug }], ...(excludeId && { _id: { $ne: excludeId } }) }).session(session ?? null);

async function resolveSlug(type, { manual, data, excludeId, session }) {
  const def = type.definition;
  if (def.slug === false) {
    if (manual !== undefined) throwIssues([{ path: 'slug', message: 'This content type has no slug' }], '');
    return undefined;
  }
  const max = def.slug.maxLength;
  if (manual !== undefined) {
    if (manual.length > max || !SLUG_PATTERN.test(manual)) throwIssues([{ path: 'slug', message: `Use lowercase letters, digits and single hyphens (max ${max})` }], '');
    if (await slugTaken(type.key, manual, excludeId, session)) throw AppError.conflict('That slug is already in use', [{ path: 'slug', message: 'Already in use' }]);
    return manual;
  }
  const base = slugify(data[def.slug.source], max) || type.key;
  const slug = await uniqueSlug(base, (cand) => slugTaken(type.key, cand, excludeId, session), max);
  if (!slug) throw AppError.conflict('Could not generate a unique slug. Enter one manually.');
  return slug;
}

const scopeFilter = (type, c) => ({ type: type.key, ...(c.ownOnly && { author: c.user._id }) });

/** 404 (not 403) for entries outside the caller's scope, so authors cannot probe for other people's content. */
async function loadEntry(type, id, c, { session } = {}) {
  const q = ContentEntry.findOne({ _id: id, ...scopeFilter(type, c) }).populate('author', 'name').lean();
  if (session) q.session(session);
  const entry = await q;
  if (!entry) throw notFound();
  return entry;
}

const reload = (id) => ContentEntry.findById(id).populate('author', 'name').populate('updatedBy', 'name').lean();

function allowedActions(entry, type, access) {
  const can = (a) => access.can(type.key, a);
  const live = !!entry.live;
  const out = [];
  for (const action of ACTIONS) {
    if (!can(ACTION_PERMISSION[action])) continue;
    const plan = planTransition({
      action, status: entry.status, isLive: live, upToDate: live && entry.live.version === entry.version,
      requireApproval: type.definition.workflow.requireApproval, canApprove: can('approve'),
    });
    if (plan.ok) out.push(action);
  }
  if (can('edit')) out.push('edit', 'restore');
  if (can('create')) out.push('duplicate');
  if (can('delete') && !live) out.push('delete');
  return out;
}

const present = (entry, type, c) => toAdmin(entry, type.definition, { allowedActions: allowedActions(entry, type, c.access) });

const record = (action, type, entry, c, extra = {}) =>
  audit.record({
    actor: c.user, action, targetType: `content:${type.key}`, targetId: entry._id ?? entry.id,
    metadata: { type: type.key, title: titleOf(type.definition, entry.data), slug: entry.slug, version: entry.version, ...extra }, ctx: c.audit,
  });

const revisionRow = (entry, type, c, action, summary) => ({
  entry: entry._id, type: type.key, typeVersion: type.version, version: entry.version, slug: entry.slug, data: entry.data,
  action, summary, by: c.user._id, byEmail: c.user.email,
});

/* ------------------------------------------------------------------ queries */

export async function list(type, q, c) {
  const def = type.definition;
  const filter = scopeFilter(type, c);
  if (q.status) filter.status = q.status;
  if (q.live !== undefined) filter.live = q.live ? { $ne: null } : null;
  if (q.q) filter.searchText = { $regex: escapeRegex(q.q.toLowerCase()) };

  for (const [key, raw] of Object.entries(q.where ?? {})) {
    const f = def.fields.find((x) => x.key === key && (x.indexed || x.unique));
    if (!f) throw AppError.validation('Invalid filter', [{ path: `where.${key}`, message: 'Only indexed fields can be filtered' }]);
    const coerce = (v) => (f.type === 'number' ? Number(v) : f.type === 'boolean' ? v === 'true' : v);
    const values = String(raw).split(',').map(coerce);
    if (values.some((v) => (typeof v === 'number' && Number.isNaN(v)))) throw AppError.validation('Invalid filter', [{ path: `where.${key}`, message: 'Not a number' }]);
    if (['reference', 'taxonomy'].includes(f.type) && values.some((v) => !/^[a-f\d]{24}$/i.test(v))) throw AppError.validation('Invalid filter', [{ path: `where.${key}`, message: 'Invalid id' }]);
    filter[`data.${key}`] = values.length > 1 ? { $in: values } : values[0];
  }

  const raw = q.sort ?? `${def.defaultSort.direction === 'desc' ? '-' : ''}${def.defaultSort.field}`;
  const dir = raw.startsWith('-') ? -1 : 1;
  const field = raw.replace(/^-/, '');
  const sortable = CORE_SORT.has(field) || def.fields.some((f) => f.key === field && f.indexed);
  if (!sortable) throw AppError.validation('Invalid sort', [{ path: 'sort', message: `Sort by ${[...CORE_SORT].join(', ')} or an indexed field` }]);
  const sortKey = CORE_SORT.has(field) ? field : `data.${field}`;

  const skip = (q.page - 1) * q.limit;
  const [rows, total] = await Promise.all([
    ContentEntry.find(filter).sort({ [sortKey]: dir, _id: 1 }).skip(skip).limit(q.limit).populate('author', 'name').lean(),
    ContentEntry.countDocuments(filter),
  ]);
  return { items: rows.map((r) => toAdmin(r, def, { summary: true })), page: q.page, limit: q.limit, total };
}

export async function get(type, id, c) {
  return present(await loadEntry(type, id, c), type, c);
}

/* ------------------------------------------------------------------ writes */

async function insertEntry(type, { data, manualSlug, action, summary }, c) {
  const def = type.definition;
  assertTitle(def, data);
  const { issues, refIds } = await verifyReferences(def, data, { mode: 'draft' });
  throwIssues(issues);

  let created;
  try {
    created = await withTransaction(async (session) => {
      const slug = await resolveSlug(type, { manual: manualSlug, data, session });
      const [doc] = await ContentEntry.create([{
        type: type.key, typeVersion: type.version, slug, status: 'draft', data, version: 1,
        searchText: buildSearchText(def, data), author: c.user._id, createdBy: c.user._id, updatedBy: c.user._id, refIds,
      }], { session });
      await ContentEntryVersion.create([revisionRow(doc, type, c, action, summary)], { session });
      return doc;
    });
  } catch (err) {
    throw mapDuplicate(err);
  }
  return created;
}

export async function create(type, body, c) {
  const input = withoutNulls(body.data);
  assertKnownKeys(type.definition, input);
  const data = validateData(type, input, 'draft');
  const doc = await insertEntry(type, { data, manualSlug: body.slug, action: 'create', summary: body.summary }, c);
  await record(AUDIT.CONTENT_CREATED, type, doc, c);
  return present(await reload(doc._id), type, c);
}

export async function duplicate(type, id, c) {
  const def = type.definition;
  const src = await loadEntry(type, id, c);
  const data = structuredClone(src.data);
  for (const f of def.fields) if (f.unique) delete data[f.key]; // unique values cannot be copied
  const title = titleOf(def, data);
  const titleField = def.fields.find((f) => f.key === def.titleField);
  if (typeof title === 'string' && `${title} (copy)`.length <= titleField.maxLength) data[def.titleField] = `${title} (copy)`;

  const doc = await insertEntry(type, { data: validateData(type, data, 'draft'), action: 'duplicate', summary: `Duplicated from ${src.slug ?? src._id}` }, c);
  await record(AUDIT.CONTENT_DUPLICATED, type, doc, c, { from: String(src._id) });
  return present(await reload(doc._id), type, c);
}

export async function update(type, id, body, c) {
  const def = type.definition;
  const entry = await loadEntry(type, id, c);
  if (entry.version !== body.version) throw stale();

  let merged = { ...entry.data };
  if (body.data) {
    assertKnownKeys(def, body.data);
    for (const [k, v] of Object.entries(body.data)) {
      if (v === null) delete merged[k];
      else merged[k] = v;
    }
  }
  const data = validateData(type, merged, 'draft');
  assertTitle(def, data);

  const slugChanging = body.slug !== undefined && body.slug !== entry.slug;
  if (slugChanging && entry.live && !c.access.can(type.key, 'publish')) {
    throw AppError.forbidden('Changing the URL of a published entry needs publish permission');
  }
  if (!slugChanging && dataEquals(data, entry.data)) return present(entry, type, c); // nothing to save

  const { issues, refIds } = await verifyReferences(def, data, { mode: 'draft', selfId: entry._id });
  throwIssues(issues);

  try {
    await withTransaction(async (session) => {
      const slug = slugChanging ? await resolveSlug(type, { manual: body.slug, data, excludeId: entry._id, session }) : entry.slug;
      const next = entry.version + 1;
      const set = {
        data, slug, typeVersion: type.version, version: next, status: 'draft', searchText: buildSearchText(def, data),
        updatedBy: c.user._id, refIds, reviewNote: null,
      };
      const r = await ContentEntry.updateOne({ _id: entry._id, version: entry.version }, { $set: set }, { session });
      if (!r.matchedCount) throw stale();
      await ContentEntryVersion.create([revisionRow({ ...entry, ...set }, type, c, 'update', body.summary)], { session });
    });
  } catch (err) {
    throw mapDuplicate(err);
  }
  const fresh = await reload(entry._id);
  await record(AUDIT.CONTENT_UPDATED, type, fresh, c, { slugChanged: slugChanging || undefined });
  return present(fresh, type, c);
}

const ACTION_AUDIT = {
  submit: AUDIT.CONTENT_SUBMITTED, approve: AUDIT.CONTENT_APPROVED, reject: AUDIT.CONTENT_REJECTED,
  publish: AUDIT.CONTENT_PUBLISHED, unpublish: AUDIT.CONTENT_UNPUBLISHED, archive: AUDIT.CONTENT_ARCHIVED,
};

/**
 * submit | approve | reject | publish | unpublish | archive.
 * submit/approve/publish re-validate the stored data with every `required` rule, and publish also requires
 * every referenced entry to be live. Publishing copies the working data into `live`; that snapshot is the only
 * thing the public API serves.
 */
export async function transition(type, id, action, body, c) {
  const def = type.definition;
  let outcome;
  try {
    outcome = await withTransaction(async (session) => {
      const entry = await loadEntry(type, id, c, { session });
      if (body.version !== undefined && body.version !== entry.version) throw stale();

      const live = entry.live ?? null;
      const to = assertTransition({
        action, status: entry.status, isLive: !!live, upToDate: !!live && live.version === entry.version,
        requireApproval: def.workflow.requireApproval, canApprove: c.access.can(type.key, 'approve'),
      });

      const now = new Date();
      const set = { status: to, updatedBy: c.user._id };
      const ops = { $set: set };
      let previousSlug;
      let overridden;

      if (action === 'submit') set.reviewNote = null;
      if (action === 'approve' || action === 'reject') set.reviewNote = body.note ?? null;

      if (PUBLISH_MODE_ACTIONS.has(action)) {
        const data = validateData(type, entry.data, 'publish');
        const { issues, refIds } = await verifyReferences(def, data, { mode: action === 'publish' ? 'publish' : 'draft', selfId: entry._id, session });
        throwIssues(issues);
        if (action === 'publish') {
          // An explicit date (old posts keep their original date) wins; otherwise the first publication date is kept.
          const override = body.publishedAt ? new Date(body.publishedAt) : undefined;
          if (override && override > now) throw AppError.validation('Request validation failed', [{ in: 'body', path: 'publishedAt', message: 'The publish date cannot be in the future' }]);
          set.live = { slug: entry.slug, data, version: entry.version, typeVersion: type.version, publishedAt: override ?? now, publishedBy: c.user._id };
          set.liveRefIds = refIds;
          set.publishedAt = override ?? entry.publishedAt ?? now;
          overridden = override ? { from: entry.publishedAt ?? null, to: override } : undefined;
          set.reviewNote = null;
          previousSlug = live?.slug;
          if (previousSlug && previousSlug !== entry.slug) ops.$push = { slugHistory: { slug: previousSlug, at: now } };
        }
      }
      if (action === 'unpublish') { set.live = null; set.liveRefIds = []; }

      const r = await ContentEntry.updateOne({ _id: entry._id, version: entry.version }, ops, { session });
      if (!r.matchedCount) throw stale();
      return { entry, previousSlug, overridden, liveSlug: live?.slug, from: entry.status, to };
    });
  } catch (err) {
    throw mapDuplicate(err);
  }

  const fresh = await reload(id);
  await record(ACTION_AUDIT[action], type, fresh, c, { from: outcome.from, to: outcome.to, note: body.note, ...(outcome.overridden && { publishedAt: outcome.overridden.to, previousPublishedAt: outcome.overridden.from }) });

  if (action === 'publish') {
    emit(logger, EVENTS.PUBLISHED, { type: type.key, entry: fresh, slug: fresh.slug, previousSlug: outcome.previousSlug });
    if (outcome.previousSlug && outcome.previousSlug !== fresh.slug) emit(logger, EVENTS.SLUG_CHANGED, { type: type.key, id: String(fresh._id), from: outcome.previousSlug, to: fresh.slug });
    void revalidate(def, [fresh.slug, outcome.previousSlug]);
  } else if (action === 'unpublish') {
    emit(logger, EVENTS.UNPUBLISHED, { type: type.key, entry: fresh, slug: outcome.liveSlug });
    void revalidate(def, [outcome.liveSlug]);
  }
  return present(fresh, type, c);
}

/**
 * Corrects the publish date of an entry that is already live (e.g. an imported post). The working copy and its
 * version are untouched, so this is audited (old and new date) rather than written as a content revision.
 * Both the entry date (sorting, public lists) and the live snapshot date (sitemap lastmod) change together.
 */
export async function setPublishedAt(type, id, body, c) {
  const date = new Date(body.publishedAt);
  if (date > new Date()) throw AppError.validation('Request validation failed', [{ in: 'body', path: 'publishedAt', message: 'The publish date cannot be in the future' }]);
  const entry = await loadEntry(type, id, c);
  if (!entry.live) throw AppError.conflict('Only a published entry has a publish date to correct. Pass publishedAt when publishing instead');
  if (body.version !== undefined && body.version !== entry.version) throw stale();

  const previous = entry.publishedAt ?? entry.live.publishedAt ?? null;
  const r = await ContentEntry.updateOne(
    { _id: entry._id, version: entry.version, live: { $ne: null } },
    { $set: { publishedAt: date, 'live.publishedAt': date, updatedBy: c.user._id } },
  );
  if (!r.matchedCount) throw stale();

  const fresh = await reload(entry._id);
  await record(AUDIT.CONTENT_PUBLISH_DATE_CHANGED, type, fresh, c, { from: previous, to: date, note: body.note });
  void revalidate(type.definition, [fresh.live?.slug ?? fresh.slug]);
  return present(fresh, type, c);
}

export async function remove(type, id, c) {
  const entry = await loadEntry(type, id, c);
  if (entry.live) throw AppError.conflict('Unpublish this entry before deleting it');

  const user = await ContentEntry.findOne(
    { _id: { $ne: entry._id }, $or: [{ refIds: entry._id, status: { $ne: 'archived' } }, { liveRefIds: entry._id }] },
    'type data',
  ).lean();
  if (user) {
    throw AppError.conflict('This entry is still used by other content', [{ path: 'references', message: `Used by a ${user.type} entry. Remove the reference first, or archive this entry instead.` }]);
  }

  const r = await ContentEntry.deleteOne({ _id: entry._id, version: entry.version });
  if (!r.deletedCount) throw stale();
  // Revisions are append-only and are kept as history; the audit log records the deletion.
  await record(AUDIT.CONTENT_DELETED, type, entry, c);
  emit(logger, EVENTS.DELETED, { type: type.key, id: String(entry._id), slug: entry.slug, wasLive: false });
}

/* ------------------------------------------------------------------ revisions */

async function loadRevision(type, entryId, version) {
  const rev = await ContentEntryVersion.findOne({ entry: entryId, version }).lean();
  if (!rev) throw AppError.notFound('Revision not found');
  return rev;
}

export async function listRevisions(type, id, { page, limit }, c) {
  const entry = await loadEntry(type, id, c);
  const filter = { entry: entry._id };
  const [rows, total] = await Promise.all([
    ContentEntryVersion.find(filter, '-data').sort({ version: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    ContentEntryVersion.countDocuments(filter),
  ]);
  const items = rows.map(({ _id, __v, ...r }) => ({ id: String(_id), ...r, isCurrent: r.version === entry.version, isLive: entry.live?.version === r.version }));
  return { items, page, limit, total };
}

export async function getRevision(type, id, version, c) {
  const entry = await loadEntry(type, id, c);
  const { _id, __v, ...rev } = await loadRevision(type, entry._id, version);
  return { id: String(_id), ...rev, isCurrent: rev.version === entry.version, isLive: entry.live?.version === rev.version };
}

/** Field-level differences between a revision and another revision (or the current working copy). */
export async function diffRevision(type, id, version, against, c) {
  const entry = await loadEntry(type, id, c);
  const a = await loadRevision(type, entry._id, version);
  const b = against === undefined ? { version: entry.version, data: entry.data } : await loadRevision(type, entry._id, against);
  return { from: a.version, to: b.version, changes: diffData(type.definition, a.data, b.data) };
}

/** Creates a NEW draft revision from an old one. History is never rewritten; the slug is left untouched. */
export async function restoreRevision(type, id, version, body, c) {
  const def = type.definition;
  const entry = await loadEntry(type, id, c);
  if (body.version !== undefined && body.version !== entry.version) throw stale();
  const rev = await loadRevision(type, entry._id, version);

  const known = new Set(def.fields.map((f) => f.key));
  const dropped = Object.keys(rev.data).filter((k) => !known.has(k));
  const data = validateData(type, rev.data, 'draft');
  assertTitle(def, data);
  const { issues, refIds } = await verifyReferences(def, data, { mode: 'draft', selfId: entry._id });
  throwIssues(issues);

  await withTransaction(async (session) => {
    const set = {
      data, typeVersion: type.version, version: entry.version + 1, status: 'draft', searchText: buildSearchText(def, data),
      updatedBy: c.user._id, refIds, reviewNote: null,
    };
    const r = await ContentEntry.updateOne({ _id: entry._id, version: entry.version }, { $set: set }, { session });
    if (!r.matchedCount) throw stale();
    await ContentEntryVersion.create([revisionRow({ ...entry, ...set }, type, c, 'restore', `Restored from version ${version}`)], { session });
  });
  const fresh = await reload(entry._id);
  await record(AUDIT.CONTENT_RESTORED, type, fresh, c, { restoredFrom: version });
  return { entry: present(fresh, type, c), warnings: dropped.map((k) => `Field "${k}" no longer exists and was not restored`) };
}

/* ------------------------------------------------------------------ preview */

export async function createPreview(type, id, c) {
  const entry = await loadEntry(type, id, c);
  const preview = signPreviewToken(entry);
  await record(AUDIT.CONTENT_PREVIEW_CREATED, type, entry, c);
  return preview;
}
