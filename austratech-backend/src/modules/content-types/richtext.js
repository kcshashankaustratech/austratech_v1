import { z } from 'zod';

/**
 * Rich text is stored as a structured ProseMirror/TipTap-style JSON document, never raw HTML.
 * Only the node and mark types below are accepted, so there is nothing to sanitise on output:
 * the fixed frontend renders each node through its own components. Links are restricted to
 * http(s), mailto, tel and site-relative paths (no javascript: or data: URLs).
 */
export const MAX_RICHTEXT_DEPTH = 8;
const SAFE_HREF = /^(https?:\/\/[^\s]+|mailto:[^\s]+|tel:\+?[\d\s-]+|\/(?!\/)[^\s]*|#[\w-]+)$/i;

const mark = z.discriminatedUnion('type', [
  z.object({ type: z.literal('bold') }).strict(),
  z.object({ type: z.literal('italic') }).strict(),
  z.object({ type: z.literal('underline') }).strict(),
  z.object({ type: z.literal('code') }).strict(),
  z
    .object({
      type: z.literal('link'),
      attrs: z.object({ href: z.string().max(2048).regex(SAFE_HREF, 'Unsafe or invalid link'), title: z.string().max(200).optional() }).strict(),
    })
    .strict(),
]);

const textNode = z
  .object({ type: z.literal('text'), text: z.string().min(1).max(20000), marks: z.array(mark).max(5).optional() })
  .strict();

const BLOCKS = {
  paragraph: ['text', 'hardBreak'],
  heading: ['text', 'hardBreak'],
  bulletList: ['listItem'],
  orderedList: ['listItem'],
  listItem: ['paragraph', 'bulletList', 'orderedList'],
  blockquote: ['paragraph'],
  image: [],
  horizontalRule: [],
  hardBreak: [],
};
const TOP_LEVEL = ['paragraph', 'heading', 'bulletList', 'orderedList', 'blockquote', 'horizontalRule', 'image'];

/**
 * Validates a document against the allow-list (type, nesting, attrs, depth).
 * @param {unknown} doc
 * @param {{allowImages?: boolean, maxBytes?: number}} opts
 * @returns {string[]} problems (empty when valid)
 */
export function checkRichText(doc, { allowImages = false, maxBytes = 200_000 } = {}) {
  const problems = [];
  if (!doc || typeof doc !== 'object' || doc.type !== 'doc' || !Array.isArray(doc.content)) {
    return ['Must be a rich-text document ({ type: "doc", content: [...] })'];
  }
  if (Buffer.byteLength(JSON.stringify(doc)) > maxBytes) return [`Rich text exceeds ${maxBytes} bytes`];

  const visit = (node, path, allowed, depth) => {
    if (depth > MAX_RICHTEXT_DEPTH) return problems.push(`${path}: nesting too deep`);
    if (!node || typeof node !== 'object' || typeof node.type !== 'string') return problems.push(`${path}: invalid node`);
    if (!allowed.includes(node.type)) return problems.push(`${path}: "${node.type}" is not allowed here`);

    if (node.type === 'text') {
      const r = textNode.safeParse(node);
      if (!r.success) r.error.issues.forEach((i) => problems.push(`${path}.${i.path.join('.')}: ${i.message}`));
      return;
    }
    if (node.type === 'image') {
      if (!allowImages) return problems.push(`${path}: images are not enabled for this field`);
      const id = node.attrs?.mediaId;
      if (typeof id !== 'string' || !/^[a-f\d]{24}$/i.test(id)) problems.push(`${path}: image needs attrs.mediaId`);
      return;
    }
    if (node.type === 'heading') {
      if (![2, 3, 4].includes(node.attrs?.level)) problems.push(`${path}: heading level must be 2, 3 or 4`);
    }
    const children = node.content ?? [];
    if (!Array.isArray(children) || children.length > 1000) return problems.push(`${path}: invalid content`);
    children.forEach((c, i) => visit(c, `${path}.content[${i}]`, BLOCKS[node.type] ?? [], depth + 1));
  };

  doc.content.forEach((n, i) => visit(n, `content[${i}]`, TOP_LEVEL, 1));
  return problems;
}

/** Collects media ids referenced by image nodes (for reference checks in the content engine). */
export function richTextMediaIds(doc) {
  const ids = [];
  const walk = (n) => {
    if (n?.type === 'image' && n.attrs?.mediaId) ids.push(n.attrs.mediaId);
    (n?.content ?? []).forEach(walk);
  };
  walk(doc);
  return ids;
}

export const emptyRichText = () => ({ type: 'doc', content: [] });
