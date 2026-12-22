import { AppError } from '../../core/AppError.js';
import * as audit from '../audit/audit.service.js';
import { AUDIT } from '../audit/audit.actions.js';
import { User } from '../users/user.model.js';
import { Role } from './role.model.js';
import { assertTypeKeysExist } from '../content-types/registry.service.js';

const checkTypes = (input) => (input.contentPermissions ? assertTypeKeysExist(input.contentPermissions.map((p) => p.contentType)) : undefined);

export const list = () => Role.find().sort({ isSystem: -1, name: 1 });

export async function get(id) {
  const role = await Role.findById(id);
  if (!role) throw AppError.notFound('Role not found');
  return role;
}

export async function create(input, actor, ctx) {
  await checkTypes(input);
  if (await Role.exists({ key: input.key })) throw AppError.conflict('A role with this key already exists');
  const role = await Role.create({ ...input, isSystem: false, superAdmin: false });
  await audit.record({ actor, action: AUDIT.ROLE_CREATED, targetType: 'role', targetId: role._id, metadata: { key: role.key }, ctx });
  return role;
}

export async function update(id, input, actor, ctx) {
  const role = await get(id);
  if (role.superAdmin) throw AppError.forbidden('The Super Admin role cannot be modified');
  await checkTypes(input);
  const before = { contentPermissions: role.contentPermissions, systemPermissions: role.systemPermissions, mfaRequired: role.mfaRequired };
  role.set(input);
  await role.save();
  await audit.record({ actor, action: AUDIT.ROLE_UPDATED, targetType: 'role', targetId: role._id, metadata: { key: role.key, before, after: input }, ctx });
  return role;
}

export async function remove(id, actor, ctx) {
  const role = await get(id);
  if (role.isSystem) throw AppError.forbidden('System roles cannot be deleted');
  if (await User.exists({ roles: role._id })) throw AppError.conflict('This role is assigned to users. Reassign them first.');
  await role.deleteOne();
  await audit.record({ actor, action: AUDIT.ROLE_DELETED, targetType: 'role', targetId: id, metadata: { key: role.key }, ctx });
}
