/**
 * Approved frontend templates. A content type is only publicly available when the template it
 * names is listed here AND `approved` is true. Flip `approved` in the SAME release as the
 * developer-built Next.js component (Step 6). Administrators cannot change this list: new
 * presentation patterns are a code release (requirements 3.3 and acceptance "Frontend mapping").
 */



// export const TEMPLATES = Object.freeze({
//   'page-detail': { kind: 'detail', approved: false },
//   'blog-list': { kind: 'list', approved: false },
//   'blog-detail': { kind: 'detail', approved: false },
//   'service-list': { kind: 'list', approved: false },
//   'service-detail': { kind: 'detail', approved: false },
//   'project-list': { kind: 'list', approved: false },
//   'project-detail': { kind: 'detail', approved: false },
//   'team-list': { kind: 'list', approved: false },
//   'testimonial-cards': { kind: 'list', approved: false },
//   'partner-logos': { kind: 'list', approved: false },
// });

export const TEMPLATES = Object.freeze({
  'page-detail': { kind: 'detail', approved: true },
  'blog-list': { kind: 'list', approved: true },
  'blog-detail': { kind: 'detail', approved: true },
  'service-list': { kind: 'list', approved: true },
  'service-detail': { kind: 'detail', approved: true },
  'project-list': { kind: 'list', approved: true },
  'project-detail': { kind: 'detail', approved: true },
  'team-list': { kind: 'list', approved: true },
  'testimonial-cards': { kind: 'list', approved: true },
  'partner-logos': { kind: 'list', approved: true },
});

export const isTemplateKnown = (key) => Object.hasOwn(TEMPLATES, key);
export const isTemplateApproved = (key) => TEMPLATES[key]?.approved === true;
