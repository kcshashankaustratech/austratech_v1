// Field names per content type. They must match the backend definitions, which reject unknown fields.
export const CONTENT_FORMS = {
  'blog-post': {
    summary: { key: 'excerpt', label: 'Excerpt', max: 160 },
    body: { key: 'body', label: 'Article content', required: true },
    bodyImages: true,
    media: [
      { key: 'featuredImage', label: 'Featured image', required: true },
      { key: 'socialImage', label: 'Social share image', hint: '1200:630 ratio, at least 1200 × 630 px.', seo: true }
    ]
  },
  service: {
    summary: { key: 'summary', label: 'Summary', max: 160 },
    body: { key: 'description', label: 'Description' },
    media: [
      { key: 'image', label: 'Image', required: true },
      { key: 'socialImage', label: 'Social share image', hint: '1200:630 ratio, at least 1200 × 630 px.', seo: true }
    ]
  },
  project: {
    summary: { key: 'summary', label: 'Summary', max: 160 },
    body: { key: 'description', label: 'Description' },
    media: [
      { key: 'heroImage', label: 'Hero image', required: true },
      { key: 'gallery', label: 'Gallery', multiple: true, max: 12 },
      { key: 'socialImage', label: 'Social share image', hint: '1200:630 ratio, at least 1200 × 630 px.', seo: true }
    ],
    bodyImages: true
  },
  page: {
    body: { key: 'body', label: 'Content' },
    bodyImages: true,
    media: [
      { key: 'heroImage', label: 'Hero image', hint: '16:9, at least 1600 × 900 px.' },
      { key: 'socialImage', label: 'Social share image', hint: '1200:630 ratio, at least 1200 × 630 px.', seo: true }
    ]
  },
  'team-member': {
    title: { key: 'name', label: 'Name', max: 80 },
    noSlug: true,
    extra: [
      { key: 'role', label: 'Role / designation', required: true, max: 80 },
      { key: 'displayOrder', label: 'Display order', type: 'number', default: 0 }
    ],
    body: { key: 'bio', label: 'Biography' },
    media: [{ key: 'portrait', label: 'Portrait', required: true, hint: '4:5 ratio, at least 800 × 1000 px.' }]
  },
  partner: {
    title: { key: 'name', label: 'Partner name', max: 80 },
    noSlug: true,
    extra: [
      { key: 'websiteUrl', label: 'Website', type: 'url' },
      { key: 'visible', label: 'Show on website', type: 'checkbox', default: true },
      { key: 'displayOrder', label: 'Display order', type: 'number', default: 0 }
    ],
    media: [{ key: 'logo', label: 'Logo', required: true }]
  },
  testimonial: {
    title: { key: 'authorName', label: 'Name', max: 80 },
    noSlug: true,
    extra: [
      { key: 'quote', label: 'Quote', type: 'textarea', required: true, max: 400 },
      { key: 'authorRole', label: 'Job title', max: 80 },
      { key: 'organisation', label: 'Organisation', max: 80 },
      { key: 'visible', label: 'Show on website', type: 'checkbox', default: true },
      { key: 'displayOrder', label: 'Display order', type: 'number', default: 0 }
    ],
    media: [{ key: 'photo', label: 'Photo or logo' }]
  }
};

export const titleField = type => CONTENT_FORMS[type].title || { key: 'title', label: 'Title' };

// An inline image is written in the article text as [[image:MEDIA_ID]].
const IMAGE_TOKEN = /\[\[image:([a-f\d]{24})\]\]/i;
const imageNode = mediaId => ({ type: 'image', attrs: { mediaId } });

const parseDoc = text => {
  try {
    const parsed = JSON.parse(text);
    return parsed?.type === 'doc' ? parsed : null;
  } catch {
    return null; // plain text
  }
};

export function insertImage(value, mediaId, position = value.length) {
  const doc = parseDoc(value);
  if (doc) return JSON.stringify({ ...doc, content: [...(doc.content || []), imageNode(mediaId)] }, null, 2);

  return [value.slice(0, position).trimEnd(), `[[image:${mediaId}]]`, value.slice(position).trimStart()]
    .filter(Boolean)
    .join('\n\n');
}

const isPlainBlock = node =>
  (node.type === 'image' && Object.keys(node.attrs || {}).join() === 'mediaId') ||
  (node.type === 'paragraph' &&
    (node.content || []).every(c => c.type === 'hardBreak' || (c.type === 'text' && !c.marks?.length)));

// Simple documents are edited as plain text. Formatted ones stay as JSON so nothing is lost.
export function bodyToText(doc) {
  if (!doc) return '';
  if (typeof doc === 'string') return doc;
  if (!doc.content?.every(isPlainBlock)) return JSON.stringify(doc, null, 2);
  return doc.content
    .map(p =>
      p.type === 'image'
        ? `[[image:${p.attrs.mediaId}]]`
        : (p.content || []).map(c => (c.type === 'hardBreak' ? '\n' : c.text)).join('')
    )
    .join('\n\n');
}

export function textToBody(value) {
  const text = value.replace(/\r\n/g, '\n').trim();
  if (!text) return null;

  const doc = parseDoc(text);
  if (doc) return doc;

  const blocks = text
    .replace(new RegExp(IMAGE_TOKEN, 'gi'), '\n\n$&\n\n')
    .split(/\n{2,}/)
    .map(block => block.trim())
    .filter(Boolean);

  return {
    type: 'doc',
    content: blocks.map(block => {
      const image = block.match(IMAGE_TOKEN);
      if (image) return imageNode(image[1]);

      return {
        type: 'paragraph',
        content: block
          .split('\n')
          .flatMap((line, i) => [
            ...(i ? [{ type: 'hardBreak' }] : []),
            ...(line ? [{ type: 'text', text: line }] : [])
          ])
      };
    })
  };
}

const idOf = value => (typeof value === 'string' ? value : value?.id || '');

export function toForm(type, entry) {
  const config = CONTENT_FORMS[type];
  const d = entry?.data || {};

  return {
    title: d[titleField(type).key] || '',
    slug: entry?.slug || '',
    summary: config.summary ? d[config.summary.key] || '' : '',
    body: config.body ? bodyToText(d[config.body.key]) : '',
    note: '',
    extra: Object.fromEntries(
      (config.extra || []).map(f => [f.key, d[f.key] ?? f.default ?? ''])
    ),
    seo: d.seo || {}, // kept so that other SEO values survive a save
    media: Object.fromEntries(
      config.media.map(m => {
        const value = m.seo ? d.seo?.[m.key] : d[m.key];
        return [m.key, m.multiple ? (value || []).map(idOf).filter(Boolean) : idOf(value)];
      })
    )
  };
}

// null tells the backend to clear a field.
export function toPayload(type, form) {
  const config = CONTENT_FORMS[type];
  const data = { [titleField(type).key]: form.title };

  if (config.body) data[config.body.key] = textToBody(form.body);
  if (config.summary) data[config.summary.key] = form.summary || null;

  (config.extra || []).forEach(f => {
    const value = form.extra[f.key];
    if (value === '') data[f.key] = null;
    else data[f.key] = f.type === 'number' ? Number(value) : value;
  });

  config.media.forEach(m => {
    const value = form.media[m.key];
    if (!m.seo) {
      data[m.key] = value?.length ? value : null;
      return;
    }
    const { [m.key]: _old, ...seo } = form.seo;
    if (value) seo[m.key] = value;
    data.seo = Object.keys(seo).length ? seo : null;
  });

  return {
    data,
    ...(!config.noSlug && form.slug.trim() ? { slug: form.slug.trim() } : {}),
    ...(form.note.trim() ? { summary: form.note.trim() } : {})
  };
}
