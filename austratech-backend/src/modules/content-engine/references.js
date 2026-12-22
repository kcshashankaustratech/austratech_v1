import mongoose from 'mongoose';
import { collectReferences } from '../content-types/validatorBuilder.js';
import { ContentEntry } from './contentEntry.model.js';

/**
 * Verifies that everything an entry points at exists and is usable, and returns the flat id list.
 *   entry  -> content_entries   (same type; must be LIVE before the referring entry can be published)
 *   term   -> taxonomy_terms    ({ _id, taxonomy })              } Step 5 models must use these collection
 *   media  -> media_assets      ({ _id, kind, width, height })   } and field names, or call registerChecker()
 * Until Step 5 exists those collections are empty, so any term/media id is (correctly) rejected.
 */
const checkers = {
  async entry({ ids, target, mode, session }) {
    const found = await ContentEntry.find({ _id: { $in: ids }, type: target }, 'live status').session(session ?? null).lean();
    const byId = new Map(found.map((e) => [String(e._id), e]));
    return ids.map((id) => {
      const e = byId.get(id.toLowerCase());
      if (!e) return 'Referenced entry does not exist';
      if (mode === 'publish' && !e.live) return 'Referenced entry must be published first';
      return null;
    });
  },
  async term({ ids, target, session }) {
    const col = mongoose.connection.collection('taxonomy_terms');
    const found = await col.find({ _id: { $in: ids.map((i) => new mongoose.Types.ObjectId(i)) }, taxonomy: target }, { session, projection: { _id: 1 } }).toArray();
    const have = new Set(found.map((d) => String(d._id)));
    return ids.map((id) => (have.has(id.toLowerCase()) ? null : 'Term does not exist in this taxonomy'));
  },
  async media({ ids, target, rules, session }) {
    const col = mongoose.connection.collection('media_assets');
    const found = await col.find({ _id: { $in: ids.map((i) => new mongoose.Types.ObjectId(i)) } }, { session }).toArray();
    const byId = new Map(found.map((d) => [String(d._id), d]));
    return ids.map((id) => {
      const a = byId.get(id.toLowerCase());
      if (!a) return 'Media asset does not exist';
      if (target === 'image' && a.kind && a.kind !== 'image') return 'Must be an image';
      if (target === 'file' && a.kind && a.kind === 'image') return null; // images are acceptable as files
      return rules ? imageRuleProblem(a, rules) : null;
    });
  },
};

/** Lets Step 5 replace a checker (e.g. to use its own models) without editing the engine. */
export const registerChecker = (kind, fn) => { checkers[kind] = fn; };

function imageRuleProblem(a, { aspectRatio, minWidth, minHeight }) {
  if (!a.width || !a.height) return null; // dimensions unknown (e.g. SVG): the media module decides
  if (minWidth && a.width < minWidth) return `Image must be at least ${minWidth}px wide`;
  if (minHeight && a.height < minHeight) return `Image must be at least ${minHeight}px tall`;
  if (aspectRatio) {
    const [w, h] = aspectRatio.split(':').map(Number);
    if (Math.abs(a.width / a.height - w / h) / (w / h) > 0.02) return `Image must have a ${aspectRatio} aspect ratio`;
  }
  return null;
}

/**
 * @returns {{issues: {path: string, message: string}[], refIds: ObjectId[]}}
 * @param {{mode: 'draft'|'publish', selfId?: string, session?: ClientSession}} opts
 */
export async function verifyReferences(definition, data, { mode, selfId, session } = {}) {
  const refs = collectReferences(definition, data);
  const issues = [];
  const all = new Set();

  for (const ref of refs) {
    const ids = ref.ids.filter((i) => typeof i === 'string');
    ids.forEach((i) => all.add(i.toLowerCase()));
    if (ref.kind === 'entry' && selfId && ids.some((i) => i.toLowerCase() === String(selfId).toLowerCase())) {
      issues.push({ path: ref.path, message: 'An entry cannot reference itself' });
      continue;
    }
    const problems = await checkers[ref.kind]({ ...ref, ids, mode, session });
    problems.forEach((message, i) => { if (message) issues.push({ path: ref.path, message: ids.length > 1 ? `${message} (item ${i + 1})` : message }); });
  }
  return { issues, refIds: [...all].map((i) => new mongoose.Types.ObjectId(i)) };
}
