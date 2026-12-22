import { defineContentType } from '../define.js';
import { displayOrder } from './helpers.js';

export default defineContentType({
  key: 'partner',
  name: 'Partner',
  pluralName: 'Partners',
  description: 'Partner logos shown on the home page.',
  icon: 'handshake',
  titleField: 'name',
  slug: false,
  fields: [
    { type: 'text', key: 'name', label: 'Partner name', required: true, maxLength: 80, searchable: true, public: true },
    { type: 'image', key: 'logo', label: 'Logo', required: true, public: true },
    { type: 'url', key: 'websiteUrl', label: 'Website', public: true },
    { type: 'boolean', key: 'visible', label: 'Show on website', default: true, indexed: true, public: true },
    displayOrder(),
  ],
  listColumns: ['name', 'visible', 'displayOrder', 'status'],
  defaultSort: { field: 'displayOrder', direction: 'asc' },
  presentation: { listTemplate: 'partner-logos' },
});
