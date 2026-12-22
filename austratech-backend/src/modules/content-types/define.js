import { contentTypeSchema } from './definition.schema.js';
import { compileEntryValidator } from './validatorBuilder.js';
import { isTaxonomyKnown } from './taxonomies.config.js';
import { isTemplateKnown } from './templates.registry.js';

export class DefinitionError extends Error {
  constructor(key, issues) {
    super(`Invalid content type "${key}":\n${issues.map((i) => `  - ${i.path}: ${i.message}`).join('\n')}`);
    this.name = 'DefinitionError';
    this.issues = issues;
  }
}

const fmt = (issues) => issues.map((i) => ({ path: i.path.join('.') || '(root)', message: i.message }));

/** Fills computed values so a stored definition is fully explicit and hashes deterministically. */
function normalize(def) {
  const out = structuredClone(def);
  if (out.slug) out.slug.source ??= out.titleField;
  out.listColumns ??= [out.titleField, 'status', 'updatedAt'];
  for (const f of out.fields) {
    f.public ??= false;
    if (f.type === 'group') for (const c of f.fields) c.public ??= f.public;
  }
  return out;
}

/**
 * Validates and normalises one content-type definition. Throws DefinitionError with every problem.
 * Defaults are checked against the field's own validator so a bad default fails at deploy, not at runtime.
 */
export function defineContentType(input) {
  const parsed = contentTypeSchema.safeParse(input);
  if (!parsed.success) throw new DefinitionError(input?.key ?? '(unknown)', fmt(parsed.error.issues));
  const def = normalize(parsed.data);

  const problems = [];
  const check = (fields, basePath) =>
    fields.forEach((f, i) => {
      if (f.default !== undefined) {
        const single = compileEntryValidator({ ...def, fields: [{ ...f, required: false, visibleWhen: undefined }], titleField: f.key }, { mode: 'draft' });
        const r = single.validate({ [f.key]: f.default });
        if (!r.success) problems.push({ path: `${basePath}.${i}.default`, message: r.issues[0].message });
      }
      if (f.type === 'group') check(f.fields, `${basePath}.${i}.fields`);
    });
  check(def.fields, 'fields');
  if (problems.length) throw new DefinitionError(def.key, problems);
  return Object.freeze(def);
}

/** Cross-type checks: unique keys/routes, reference targets, taxonomies and template names. */
export function validateRegistry(definitions) {
  const problems = [];
  const keys = new Map(definitions.map((d) => [d.key, d]));
  if (keys.size !== definitions.length) problems.push({ path: 'registry', message: 'Duplicate content type keys' });

  const routes = new Map();
  for (const d of definitions) {
    const { publicRoute, listTemplate, detailTemplate } = d.presentation;
    if (publicRoute) {
      if (routes.has(publicRoute)) problems.push({ path: `${d.key}.presentation.publicRoute`, message: `Route ${publicRoute} is already used by "${routes.get(publicRoute)}"` });
      routes.set(publicRoute, d.key);
    }
    for (const t of [listTemplate, detailTemplate].filter(Boolean)) {
      if (!isTemplateKnown(t)) problems.push({ path: `${d.key}.presentation`, message: `Unknown template "${t}". Add it to templates.registry.js with the frontend component.` });
    }
    for (const f of d.fields) {
      if (f.type === 'reference' && !keys.has(f.to)) problems.push({ path: `${d.key}.${f.key}`, message: `References unknown content type "${f.to}"` });
      if (f.type === 'taxonomy' && !isTaxonomyKnown(f.taxonomy)) problems.push({ path: `${d.key}.${f.key}`, message: `Unknown taxonomy "${f.taxonomy}"` });
    }
  }
  if (problems.length) throw new DefinitionError('registry', problems);
}
