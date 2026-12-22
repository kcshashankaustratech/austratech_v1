import { defineContentType } from '../define.js';
// import { PORTRAIT_4_5, displayOrder } from './helpers.js';
import {  displayOrder } from './helpers.js';

export default defineContentType({
  key: 'team-member',
  name: 'Team member',
  pluralName: 'Team',
  description: 'People shown on /team and used as blog authors.',
  icon: 'users',
  titleField: 'name',
  slug: false,
  fields: [
    { type: 'text', key: 'name', label: 'Name', required: true, maxLength: 80, searchable: true, public: true },
    { type: 'text', key: 'role', label: 'Role / designation', required: true, maxLength: 80, public: true },
    { type: 'richtext', key: 'bio', label: 'Biography', public: true },
    { type: 'image', key: 'portrait', label: 'Portrait', required: true,
      // rules: PORTRAIT_4_5, 
      public: true },
    {
      type: 'group', key: 'socialLinks', label: 'Social links', repeatable: true, maxItems: 6, public: true,
      fields: [
        { type: 'select', key: 'platform', label: 'Platform', required: true, options: ['linkedin', 'x', 'github', 'facebook', 'instagram', 'youtube'].map((v) => ({ value: v, label: v })) },
        { type: 'url', key: 'url', label: 'Profile URL', required: true },
      ],
    },
    displayOrder(),
  ],
  listColumns: ['name', 'role', 'displayOrder', 'status'],
  defaultSort: { field: 'displayOrder', direction: 'asc' },
  presentation: { listTemplate: 'team-list', publicRoute: '/team' },
});
