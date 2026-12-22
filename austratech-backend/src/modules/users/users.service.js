import { AppError } from '../../core/AppError.js';
import { escapeRegex, parsePage } from '../../utils/schemas.js';
import * as audit from '../audit/audit.service.js';
import { AUDIT } from '../audit/audit.actions.js';
import { hashPassword } from '../auth/password.js';
import * as authService from '../auth/auth.service.js';
import * as mfa from '../auth/mfa.service.js';
import * as tokens from '../auth/token.service.js';
import { Role } from '../roles/role.model.js';
import { User } from './user.model.js';

const load = async (id) => {
  const user = await User.findById(id).populate('roles');
  if (!user) throw AppError.notFound('User not found');
  return user;
};

async function resolveRoles(roleIds) {
  const roles = await Role.find({ _id: { $in: roleIds } });
  if (roles.length !== new Set(roleIds).size) throw AppError.validation('One or more roles do not exist');
  return roles;
}

/** Guard: the system must always keep at least one active Super Admin. */
async function assertNotLastSuperAdmin(userId) {
  const superRoles = await Role.find({ superAdmin: true }).select('_id');
  const others = await User.countDocuments({ _id: { $ne: userId }, status: 'active', roles: { $in: superRoles.map((r) => r._id) } });
  if (others === 0) throw AppError.conflict('At least one active Super Admin is required');
}
const isSuper = (user) => user.roles.some((r) => r.superAdmin);

function assertPasswordNotEmail(password, email) {
  if (password.toLowerCase() === email) throw AppError.validation('Password must not be your email address');
}

export async function list({ page, limit, q, status, role }) {
  const filter = {};
  if (status) filter.status = status;
  if (role) filter.roles = role;
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ name: rx }, { email: rx }];
  }
  const { skip } = parsePage({ page, limit });
  const [items, total] = await Promise.all([
    User.find(filter).populate('roles').sort({ createdAt: -1 }).skip(skip).limit(limit),
    User.countDocuments(filter),
  ]);
  return { items, total };
}

export const get = load;

/** Super Admin creates the account with its password; the user can sign in straight away. */
export async function create({ email, name, roleIds, password }, actor, ctx) {
  if (await User.exists({ email })) throw AppError.conflict('A user with this email already exists');
  await resolveRoles(roleIds);
  assertPasswordNotEmail(password, email);
  const user = await User.create({ email, name, roles: roleIds, passwordHash: await hashPassword(password) });
  await audit.record({ actor, action: AUDIT.USER_CREATED, targetType: 'user', targetId: user._id, metadata: { email, roleIds }, ctx });
  return load(user._id);
}

/** Super Admin sets a new password for another user, which signs that user out everywhere. */
export async function setUserPassword(id, { password }, actor, ctx) {
  const user = await load(id);
  if (String(user._id) === String(actor._id)) throw AppError.conflict('Use change-password for your own account');
  assertPasswordNotEmail(password, user.email);
  await authService.setPassword(user, password);
  await audit.record({ actor, action: AUDIT.USER_PASSWORD_SET, targetType: 'user', targetId: id, ctx });
  return load(id);
}

export async function update(id, input, actor, ctx) {
  const user = await load(id);
  const changes = {};
  if (input.name) changes.name = input.name;
  if (input.roleIds) {
    // Otherwise anyone with users.manage could make themselves Super Admin.
    if (!actor.roles.some((r) => r.superAdmin)) throw AppError.forbidden('Only a Super Admin can change roles');
    const roles = await resolveRoles(input.roleIds);
    if (isSuper(user) && !roles.some((r) => r.superAdmin)) await assertNotLastSuperAdmin(user._id);
    changes.roles = input.roleIds;
  }
  const rolesChanged = !!changes.roles;
  await User.updateOne({ _id: id }, { $set: changes, ...(rolesChanged && { $inc: { tokenVersion: 1 } }) });
  if (rolesChanged) await tokens.revokeAllForUser(id); // new role takes effect on next sign-in
  await audit.record({ actor, action: AUDIT.USER_UPDATED, targetType: 'user', targetId: id, metadata: input, ctx });
  return load(id);
}

export async function deactivate(id, actor, ctx) {
  const user = await load(id);
  if (String(user._id) === String(actor._id)) throw AppError.conflict('You cannot deactivate your own account');
  if (isSuper(user)) await assertNotLastSuperAdmin(user._id);
  await User.updateOne({ _id: id }, { $set: { status: 'deactivated', deactivatedAt: new Date() }, $inc: { tokenVersion: 1 } });
  await tokens.revokeAllForUser(id);
  await audit.record({ actor, action: AUDIT.USER_DEACTIVATED, targetType: 'user', targetId: id, ctx });
  return load(id);
}

export async function reactivate(id, actor, ctx) {
  await load(id);
  await User.updateOne({ _id: id }, { $set: { status: 'active' }, $unset: { deactivatedAt: '', lockUntil: '' } });
  await audit.record({ actor, action: AUDIT.USER_REACTIVATED, targetType: 'user', targetId: id, ctx });
  return load(id);
}

/** Lost authenticator: clears MFA so the user re-enrols at next sign-in. */
export async function resetUserMfa(id, actor, ctx) {
  await load(id);
  await mfa.resetMfa(id);
  await User.updateOne({ _id: id }, { $inc: { tokenVersion: 1 } });
  await tokens.revokeAllForUser(id);
  await audit.record({ actor, action: AUDIT.MFA_RESET, targetType: 'user', targetId: id, ctx });
  return load(id);
}
