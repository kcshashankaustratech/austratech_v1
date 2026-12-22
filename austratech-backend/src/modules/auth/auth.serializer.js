export const toPublicUser = (user) => ({
  id: String(user._id),
  email: user.email,
  name: user.name,
  status: user.status,
  roles: (user.roles ?? []).map((r) => ({ id: String(r._id ?? r), key: r.key, name: r.name })),
  mfaEnabled: !!user.mfa?.enabled,
  lastLoginAt: user.lastLoginAt ?? null,
  createdAt: user.createdAt,
});
