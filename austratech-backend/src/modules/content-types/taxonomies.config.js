/** Taxonomies available to `taxonomy` fields. Terms are managed in Step 5 (taxonomy module). */
export const TAXONOMIES = Object.freeze({
  'blog-category': { name: 'Blog categories', hierarchical: false },
  tag: { name: 'Tags', hierarchical: false },
  'project-category': { name: 'Project categories', hierarchical: false },
});
export const isTaxonomyKnown = (key) => Object.hasOwn(TAXONOMIES, key);
