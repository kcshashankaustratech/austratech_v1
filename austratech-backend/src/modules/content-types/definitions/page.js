import { defineContentType } from '../define.js';
// import { HERO_16_9, seoGroup } from './helpers.js';
import { seoGroup } from './helpers.js';

const cta = (key, label) => [
  { type: 'text', key: `${key}Label`, label: `${label} label`, maxLength: 40, public: true },
  { type: 'url', key: `${key}Url`, label: `${label} link`, allowRelative: true, public: true },
];

export default defineContentType({
  key: 'page',
  name: 'Page',
  pluralName: 'Pages',
  description: 'Fixed pages such as home (slug "home"), about-us and privacy.',
  icon: 'file',
  titleField: 'title',
  fields: [
    { type: 'text', key: 'title', label: 'Title', required: true, maxLength: 70, searchable: true, public: true },
    { type: 'text', key: 'heroHeadline', label: 'Hero headline', maxLength: 60, public: true },
    { type: 'text', key: 'heroText', label: 'Hero text', maxLength: 160, multiline: true, public: true },
    { type: 'image', key: 'heroImage', label: 'Hero image', 
      // rules: HERO_16_9, 
      public: true },
    ...cta('primaryCta', 'Primary button'),
    ...cta('secondaryCta', 'Secondary button'),
    { type: 'richtext', key: 'body', label: 'Content', allowImages: true, public: true },
    seoGroup(),
  ],
  listColumns: ['title', 'status'],
  defaultSort: { field: 'updatedAt' },
  presentation: { detailTemplate: 'page-detail', publicRoute: '/' },
});
