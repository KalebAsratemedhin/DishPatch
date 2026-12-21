/* eslint-disable no-console -- command-line script */
/**
 * Gives a user a platform role (Dishpatch staff or courier), or takes it away:
 *   pnpm --filter @dishpatch/identity-service grant-role <email> <platform_admin|ops_dispatcher|courier|none>
 * The user signs in again (or waits for the next token refresh) to pick it up.
 */
import { PLATFORM_ROLES, type PlatformRole } from '@dishpatch/contracts';
import { config } from '../config.js';
import { createDb } from '../infra/db.js';

const [email, role] = process.argv.slice(2);
if (!email || !role || (role !== 'none' && !PLATFORM_ROLES.includes(role as PlatformRole))) {
  console.error(`Usage: grant-role <email> <${PLATFORM_ROLES.join('|')}|none>`);
  process.exit(1);
}

const db = createDb(config.DATABASE_URL);
const updated = await db.user.updateMany({
  where: { email: email.toLowerCase() },
  data: { platformRole: role === 'none' ? null : (role as PlatformRole) },
});
console.log(updated.count ? `${email}: ${role}` : `No user with email ${email}`);
await db.$disconnect();
