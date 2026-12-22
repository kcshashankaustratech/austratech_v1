// Turns stored ids in already public-filtered data into what the site renders. One query per kind.
import { MediaAsset } from '../media/media.model.js';
import { Term } from '../taxonomy/taxonomy.routes.js';
import { ContentEntry } from '../content-engine/contentEntry.model.js';
import { toPublic } from '../content-engine/serialize.js';
import { findType } from '../content-types/registry.service.js';

const MEDIA = ['image', 'file'];

/** Calls visit(field, value) for each relationship or rich-text value and stores what it returns. */
function walk(fields, data, visit) {
  for (const f of fields) {
    const v = data?.[f.key];
    if (v == null) continue;
    if (f.type === 'group') (Array.isArray(v) ? v : [v]).forEach((item) => walk(f.fields, item, visit));
    else if ([...MEDIA, 'taxonomy', 'reference', 'richtext'].includes(f.type)) data[f.key] = visit(f, v);
  }
}
const eachImage = (node, fn) => {
  if (node?.type === 'image') fn(node);
  node?.content?.forEach((n) => eachImage(n, fn));
};
const media = (a) => a && ({
  id: String(a._id), url: a.url, mimeType: a.mimeType, width: a.width, height: a.height, alt: a.decorative ? '' : a.alt, title: a.title,
  variants: (a.variants ?? []).map(({ width, height, url }) => ({ width, height, url })),
});

/** items: [{definition, entry: public shape}]. `deep` follows references one level only. */
export async function expand(items, { deep = true } = {}) {
  const ids = { media: new Set(), term: new Set(), entry: new Set() };
  for (const { definition, entry } of items) {
    walk(definition.fields, entry.data, (f, v) => {
      if (f.type === 'richtext') eachImage(v, (n) => ids.media.add(n.attrs.mediaId));
      else [v].flat().forEach((id) => ids[MEDIA.includes(f.type) ? 'media' : f.type === 'taxonomy' ? 'term' : 'entry'].add(String(id)));
      return v;
    });
  }
  const index = (docs) => new Map(docs.map((d) => [String(d._id), d]));
  const [assets, terms, targets] = await Promise.all([
    MediaAsset.find({ _id: { $in: [...ids.media] } }).lean().then(index),
    Term.find({ _id: { $in: [...ids.term] } }).lean().then(index),
    deep ? ContentEntry.find({ _id: { $in: [...ids.entry] }, live: { $ne: null } }).lean() : [],
  ]);

  const linked = [];
  for (const doc of targets) {
    const type = await findType(doc.type);
    if (type?.publiclyAvailable) linked.push({ definition: type.definition, entry: toPublic(type.definition, doc) });
  }
  if (linked.length) await expand(linked, { deep: false });
  const refs = new Map(linked.map(({ entry }) => [entry.id, entry]));

  const resolve = {
    taxonomy: (id) => { const t = terms.get(String(id)); return t && { id: String(t._id), name: t.name, slug: t.slug }; },
    reference: (id) => refs.get(String(id)),
    image: (id) => media(assets.get(String(id))),
    file: (id) => media(assets.get(String(id))),
  };
  for (const { definition, entry } of items) {
    walk(definition.fields, entry.data, (f, v) => {
      if (f.type === 'richtext') {
        const copy = structuredClone(v);
        eachImage(copy, (n) => {
          const a = media(assets.get(n.attrs.mediaId));
          if (a) Object.assign(n.attrs, { src: a.url, alt: a.alt, width: a.width, height: a.height });
        });
        return copy;
      }
      // Unpublished or missing targets are dropped, never exposed as bare ids.
      return Array.isArray(v) ? v.map(resolve[f.type]).filter(Boolean) : resolve[f.type](v) ?? null;
    });
  }
  return items.map((i) => i.entry);
}
