/* eslint-disable no-console -- command-line script */
/**
 * Creates a Dishpatch staff account (platform admin by default), ready to sign in:
 *   pnpm --filter @dishpatch/identity-service create-admin <email> [--name "Full Name"] [--role ops_dispatcher]
 *
 * The password is asked for (typing hidden), or read from ADMIN_PASSWORD when there is no terminal
 * (CI, containers). It is never taken as an argument, so it stays out of shell history.
 * The email counts as verified. If the account already exists, it is given the role instead and
 * its password is left alone.
 */
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import {
  createEvent,
  emailSchema,
  passwordSchema,
  PLATFORM_ROLES,
  userRegistered,
  type PlatformRole,
} from '@dishpatch/contracts';
import { config } from '../config.js';
import { createDb } from '../infra/db.js';
import { addToOutbox } from '../infra/events.js';
import { hashPassword } from '../modules/auth/passwords.js';
import { SERVICE } from '../service.js';

const STAFF_ROLES: PlatformRole[] = PLATFORM_ROLES.filter((r) => r !== 'courier');
const USAGE = `Usage: create-admin <email> [--name "Full Name"] [--role ${STAFF_ROLES.join('|')}]`;

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

/** Reads a line from the terminal without echoing it. */
function askHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const output = rl as unknown as { _writeToOutput: (s: string) => void };
    let asked = false;
    output._writeToOutput = (s: string) => {
      // Show the question once; hide everything typed after it.
      if (!asked) {
        process.stdout.write(s);
        asked = true;
      }
    };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
  });
}

async function readPassword(): Promise<string> {
  const fromEnv = process.env.ADMIN_PASSWORD;
  if (fromEnv) return fromEnv;
  if (!process.stdin.isTTY) fail('No terminal to ask for a password: set ADMIN_PASSWORD instead.');
  const password = await askHidden('Password (at least 10 characters): ');
  const again = await askHidden('Same password again: ');
  if (password !== again) fail('The passwords don’t match.');
  return password;
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { name: { type: 'string' }, role: { type: 'string', default: 'platform_admin' } },
});
const email = emailSchema.safeParse(positionals[0] ?? '');
if (!email.success) fail(`${USAGE}\nGive a valid email address.`);
const role = values.role as PlatformRole;
if (!STAFF_ROLES.includes(role)) fail(`${USAGE}\nRole must be one of: ${STAFF_ROLES.join(', ')}.`);

const db = createDb(config.DATABASE_URL);
try {
  const existing = await db.user.findUnique({ where: { email: email.data } });
  if (existing) {
    await db.user.update({ where: { id: existing.id }, data: { platformRole: role } });
    console.log(
      `${email.data} already had an account: it is now ${role}. Its password is unchanged.`,
    );
    console.log('Sign out and in again to pick up the role.');
  } else {
    const password = passwordSchema.safeParse(await readPassword());
    if (!password.success) fail(password.error.issues[0]?.message ?? 'Invalid password');
    const name = values.name?.trim() || email.data.split('@')[0]!;
    const passwordHash = await hashPassword(password.data);
    await db.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: email.data,
          name,
          passwordHash,
          platformRole: role,
          emailVerifiedAt: new Date(),
        },
      });
      await addToOutbox(tx, [
        createEvent(
          userRegistered,
          { userId: user.id, email: user.email, name: user.name },
          { producer: SERVICE },
        ),
      ]);
    });
    console.log(`Created ${role} ${email.data} (${name}). Sign in at the dashboard to use /ops.`);
  }
} finally {
  await db.$disconnect();
}
