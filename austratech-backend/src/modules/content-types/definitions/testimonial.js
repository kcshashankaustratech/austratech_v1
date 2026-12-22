import { defineContentType } from '../define.js';
import { displayOrder } from './helpers.js';

export default defineContentType({
  key: 'testimonial',
  name: 'Testimonial',
  pluralName: 'Testimonials',
  description: 'Client quotes shown on the home page.',
  icon: 'quote',
  titleField: 'authorName',
  slug: false,
  fields: [
    { type: 'text', key: 'authorName', label: 'Name', required: true, maxLength: 80, searchable: true, public: true },
    { type: 'text', key: 'quote', label: 'Quote', required: true, maxLength: 400, multiline: true, searchable: true, public: true },
    { type: 'text', key: 'authorRole', label: 'Job title', maxLength: 80, public: true },
    { type: 'text', key: 'organisation', label: 'Organisation', maxLength: 80, public: true },
    { type: 'image', key: 'photo', label: 'Photo or logo', public: true },
    { type: 'boolean', key: 'visible', label: 'Show on website', default: true, indexed: true, public: true },
    displayOrder(),
  ],
  listColumns: ['authorName', 'organisation', 'visible', 'status'],
  defaultSort: { field: 'displayOrder', direction: 'asc' },
  presentation: { listTemplate: 'testimonial-cards' },
});
