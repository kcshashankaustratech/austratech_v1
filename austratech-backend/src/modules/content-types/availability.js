import { isTemplateApproved } from './templates.registry.js';

/** Lets frontend developers build templates against real data. Has no effect in production. */
const previewAll = () => process.env.NODE_ENV !== 'production' && process.env.PUBLIC_ALLOW_UNAPPROVED_TEMPLATES === 'true';

/** A type is public only when enabled, exposed, and every template it names is approved (developer-built). */
export function publiclyAvailable(type) {
  const p = type.definition.presentation;
  const templates = [p.listTemplate, p.detailTemplate].filter(Boolean);
  return type.enabled && !type.retired && p.publicApi && templates.length > 0 && templates.every((t) => isTemplateApproved(t) || previewAll());
}
