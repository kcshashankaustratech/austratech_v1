import { defineContentType } from '../define.js';
// import { HERO_16_9, displayOrder, seoGroup } from './helpers.js';
import {displayOrder, seoGroup } from './helpers.js';

export default defineContentType({
  key: 'project',
  name: 'Project',
  pluralName: 'Portfolio',
  description: 'Projects and case studies shown on /portfolio and the home page.',
  icon: 'folder',
  titleField: 'title',
  fields: [
    { type: 'text', key: 'title', label: 'Title', required: true, maxLength: 70, searchable: true, public: true },
    { type: 'text', key: 'summary', label: 'Summary', required: true, maxLength: 160, multiline: true, searchable: true, public: true },
    { type: 'image', key: 'heroImage', label: 'Hero image', required: true, 
      // rules: HERO_16_9, 
      public: true },
    { type: 'richtext', key: 'description', label: 'Description', allowImages: true, public: true },
    { type: 'image', key: 'gallery', label: 'Gallery', multiple: true, maxItems: 12, 
      // rules: HERO_16_9, 
      public: true },
    { type: 'taxonomy', key: 'category', label: 'Category', taxonomy: 'project-category', multiple: false, indexed: true, public: true },
    { type: 'text', key: 'client', label: 'Client', maxLength: 80, public: true },
    { type: 'text', key: 'sector', label: 'Sector', maxLength: 80, public: true },
    { type: 'boolean', key: 'featured', label: 'Feature on home page', helpText: 'The home page shows 3 featured projects.', default: false, indexed: true, public: true },
    displayOrder(),
    seoGroup(),
  ],
  listColumns: ['title', 'category', 'featured', 'status'],
  defaultSort: { field: 'displayOrder', direction: 'asc' },
  presentation: { listTemplate: 'project-list', detailTemplate: 'project-detail', publicRoute: '/portfolio' },
});
