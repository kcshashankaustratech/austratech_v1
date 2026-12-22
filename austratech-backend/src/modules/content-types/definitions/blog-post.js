import { defineContentType } from '../define.js';
// import { HERO_16_9, seoGroup } from './helpers.js';
import {seoGroup } from './helpers.js';

export default defineContentType({
  key: 'blog-post',
  name: 'Blog post',
  pluralName: 'Blog posts',
  description: 'Articles shown on /blog and the home page.',
  icon: 'newspaper',
  titleField: 'title',
  slug: { maxLength: 80 },
  fields: [
    { type: 'text', key: 'title', label: 'Title', required: true, maxLength: 100, searchable: true, public: true },
    { type: 'text', key: 'excerpt', label: 'Excerpt', required: true, maxLength: 160, multiline: true, searchable: true, public: true },
    { type: 'richtext', key: 'body', label: 'Content', required: true, allowImages: true, public: true },
    { type: 'image', key: 'featuredImage', label: 'Featured image', required: true, 
        // rules: HERO_16_9, 
        public: true },
    { type: 'reference', key: 'writer', label: 'Author', to: 'team-member', indexed: true, public: true },
    { type: 'taxonomy', key: 'category', label: 'Category', taxonomy: 'blog-category', multiple: false, indexed: true, public: true },
    { type: 'taxonomy', key: 'tags', label: 'Tags', taxonomy: 'tag', multiple: true, maxItems: 10, indexed: true, public: true },
    { type: 'text', key: 'internalNotes', label: 'Internal notes', helpText: 'Visible to staff only. Never published.', multiline: true, maxLength: 1000 },
    seoGroup(),
  ],
  listColumns: ['title', 'category', 'writer', 'status', 'publishedAt'],
  defaultSort: { field: 'publishedAt', direction: 'desc' },
  presentation: { listTemplate: 'blog-list', detailTemplate: 'blog-detail', publicRoute: '/blog' },
});
