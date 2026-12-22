import { defineContentType } from '../define.js';
// import { HERO_16_9, displayOrder, seoGroup } from './helpers.js';
import { displayOrder, seoGroup } from './helpers.js';

export default defineContentType({
  key: 'service',
  name: 'Service',
  pluralName: 'Services',
  description: 'Services shown on /services, with optional detail pages and home page cards.',
  icon: 'briefcase',
  titleField: 'title',
  fields: [
    { type: 'text', key: 'title', label: 'Title', required: true, maxLength: 70, searchable: true, public: true },
    { type: 'text', key: 'summary', label: 'Summary', required: true, maxLength: 160, multiline: true, searchable: true, public: true },
    { type: 'image', key: 'image', label: 'Image', required: true,
       // rules: HERO_16_9, 
       public: true },
    { type: 'richtext', key: 'description', label: 'Description', public: true },
    { type: 'text', key: 'ctaLabel', label: 'Button label', maxLength: 40, public: true },
    { type: 'url', key: 'ctaUrl', label: 'Button link', allowRelative: true, public: true, visibleWhen: { field: 'ctaLabel', notEmpty: true }, required: true },
    { type: 'boolean', key: 'showOnHome', label: 'Show on home page', helpText: 'The home page shows up to 6 services.', default: false, indexed: true, public: true },
    displayOrder(),
    seoGroup(),
  ],
  listColumns: ['title', 'showOnHome', 'displayOrder', 'status'],
  defaultSort: { field: 'displayOrder', direction: 'asc' },
  presentation: { listTemplate: 'service-list', detailTemplate: 'service-detail', publicRoute: '/services' },
});
