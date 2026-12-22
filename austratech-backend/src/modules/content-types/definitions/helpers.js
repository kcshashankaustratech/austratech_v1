/** Reusable field blocks for definitions. Plain data: nothing here can change layout or styling. */

/** SEO block (requirements 5.6, addendum limits: title 60, description 160, share image 1200x630). */
export const seoGroup = () => ({
  type: 'group',
  key: 'seo',
  label: 'SEO',
  repeatable: false,
  public: true,
  fields: [
    { type: 'text', key: 'title', label: 'SEO title', helpText: 'Up to 60 characters. Falls back to the title.', maxLength: 60 },
    { type: 'text', key: 'description', label: 'Meta description', helpText: 'Up to 160 characters.', maxLength: 160, multiline: true },
    { type: 'image', key: 'socialImage', label: 'Social share image', helpText: '1200 x 630 px.'
      // ,rules: { aspectRatio: '1200:630', minWidth: 1200, minHeight: 630 }
     },
    { type: 'url', key: 'canonicalUrl', label: 'Canonical URL', helpText: 'Only set when this page duplicates another.' },
    { type: 'boolean', key: 'noIndex', label: 'Hide from search engines', default: false },
  ],
});

// export const HERO_16_9 = { aspectRatio: '16:9', minWidth: 1600, minHeight: 900 };
// export const PORTRAIT_4_5 = { aspectRatio: '4:5', minWidth: 800, minHeight: 1000 };

export const displayOrder = () => ({
  type: 'number', key: 'displayOrder', label: 'Display order', helpText: 'Lower numbers appear first.',
  integer: true, min: 0, max: 9999, default: 0, indexed: true, public: true,
});
