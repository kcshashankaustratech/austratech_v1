import { randomBytes } from 'node:crypto';
import '../src/config/env.js';
import { connectDB, disconnectDB } from '../src/db/connection.js';
import { ensureSystemRoles } from '../src/modules/roles/roles.seed.js';
import { Role } from '../src/modules/roles/role.model.js';
import { User } from '../src/modules/users/user.model.js';
import { hashPassword } from '../src/modules/auth/password.js';
import { contentTypeDefinitions } from '../src/modules/content-types/definitions/index.js';
import { syncDefinitions } from '../src/modules/content-types/sync.service.js';

await connectDB();
await ensureSystemRoles();
console.log('System roles ensured: super_admin, admin, editor, author');
const synced = await syncDefinitions(contentTypeDefinitions);
console.log(`Content types synced: ${synced.created.length} created, ${synced.updated.length} updated, ${synced.unchanged.length} unchanged`);

const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
const superRole = await Role.findOne({ key: 'super_admin' });
const existingSuper = await User.exists({ roles: superRole._id });

if (existingSuper) {
  console.log('A Super Admin already exists; not creating another.');
} else if (!email) {
  console.log('No Super Admin exists. Set SEED_ADMIN_EMAIL (and optionally SEED_ADMIN_PASSWORD) and re-run.');
} else {
  const generated = !process.env.SEED_ADMIN_PASSWORD;
  const password = process.env.SEED_ADMIN_PASSWORD || randomBytes(18).toString('base64url');
  await User.create({
    email,
    name: process.env.SEED_ADMIN_NAME || 'Super Admin',
    roles: [superRole._id],
    passwordHash: await hashPassword(password),
  });
  console.log(`Super Admin created: ${email}`);
  if (generated) console.log(`Generated password (shown once, change it after first login): ${password}`);
  console.log('MFA enrolment will be required at first sign-in.');
}
await disconnectDB();
