import { AppError } from '../../core/AppError.js';
import { CONTENT_ACTIONS } from '../roles/permissions.js';
import { ContentTypeVersion } from './contentType.model.js';
import { describeFieldTypes } from './fieldTypes.js';
import { TEMPLATES } from './templates.registry.js';
import { TAXONOMIES } from './taxonomies.config.js';
import { findType, listTypes } from './registry.service.js';

const canManage = (access) => access.hasSystem('content-types.manage');

/** Staff see types they hold some permission on; technical roles also see disabled and retired types. */
const canSee = (access, t) => canManage(access) || (t.enabled && !t.retired && CONTENT_ACTIONS.some((a) => access.can(t.key, a)));

function summarize(t, access) {
  const d = t.definition;
  return {
    key: t.key, name: d.name, pluralName: d.pluralName, description: d.description, icon: d.icon,
    version: t.version, enabled: t.enabled, retired: t.retired, publiclyAvailable: t.publiclyAvailable,
    fieldCount: d.fields.length, workflow: d.workflow, presentation: d.presentation,
    lastChange: t.lastChange, syncedAt: t.syncedAt,
    permissions: Object.fromEntries(CONTENT_ACTIONS.map((a) => [a, access.can(t.key, a)])),
  };
}

export async function list(access) {
  return (await listTypes()).filter((t) => canSee(access, t)).map((t) => summarize(t, access));
}

/** Full definition: this is what the admin app renders its forms from. */
export async function get(key, access) {
  const t = await findType(key);
  if (!t || !canSee(access, t)) throw AppError.notFound('Content type not found'); // 404, not 403: do not reveal existence
  return { ...summarize(t, access), definition: t.definition };
}

export const fieldTypes = () => ({ fieldTypes: describeFieldTypes(), templates: TEMPLATES, taxonomies: TAXONOMIES });

export async function versions(key) {
  if (!(await findType(key))) throw AppError.notFound('Content type not found');
  const rows = await ContentTypeVersion.find({ key }, 'version definitionHash breaking changes createdAt').sort({ version: -1 }).lean();
  return rows.map(({ _id, __v, ...r }) => ({ id: _id.toString(), ...r }));
}

export async function version(key, n) {
  const row = await ContentTypeVersion.findOne({ key, version: n }).lean();
  if (!row) throw AppError.notFound('Version not found');
  const { _id, __v, ...rest } = row;
  return { id: _id.toString(), ...rest };
}
