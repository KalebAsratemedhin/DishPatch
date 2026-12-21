import { createLogger, signActor, type Email } from '@dishpatch/common';
import { HEADERS, type Actor, type EventEnvelope } from '@dishpatch/contracts';
import { buildApp, type AppDeps } from '../src/app.js';
import { createApiKeysService } from '../src/modules/api-keys/api-keys.service.js';
import { createAuthModule } from '../src/modules/auth/index.js';
import { createDb, type Db } from '../src/infra/db.js';

export const token = 'test-internal-token-123';
export const jwtSecret = 'test-jwt-secret-that-is-long-enough-1234';

export interface TestContext {
  app: ReturnType<typeof buildApp>;
  /** The use cases, for testing business rules without HTTP. */
  services: {
    auth: ReturnType<typeof createAuthModule>['auth'];
    apiKeys: ReturnType<typeof createApiKeysService>;
  };
  db: Db;
  emails: Email[];
  published: EventEnvelope[];
  revokedSessions: string[];
  forgottenKeys: string[];
}

/** The app with a real database and in-memory stand-ins for email, Redis and the broker. */
export function setup(databaseUrl = 'postgresql://unused@localhost:1/none'): TestContext {
  const db = createDb(databaseUrl);
  const ctx = {
    db,
    emails: [] as Email[],
    published: [] as EventEnvelope[],
    revokedSessions: [] as string[],
    forgottenKeys: [] as string[],
  };
  const deps: AppDeps = {
    logger: createLogger({ service: 'test', level: 'silent' }),
    internalToken: token,
    db,
    events: {
      publish: async (events) => {
        ctx.published.push(...events);
      },
      notify: () => undefined,
    },
    mailer: { send: async (email) => void ctx.emails.push(email) },
    denylist: { revoke: async (sessionId) => void ctx.revokedSessions.push(sessionId) },
    apiKeyCache: { forget: async (keyHash) => void ctx.forgottenKeys.push(keyHash) },
    settings: {
      jwtSecret,
      accessTokenTtlSeconds: 900,
      refreshTokenTtlDays: 30,
      cookieSecure: false,
      appUrl: 'http://app.test',
    },
    devRoutes: true,
  };
  const services = {
    auth: createAuthModule(deps).auth,
    apiKeys: createApiKeysService(db, deps.apiKeyCache),
  };
  return { ...ctx, app: buildApp(deps), services };
}

export async function resetDatabase(db: Db) {
  await db.$executeRawUnsafe(
    'TRUNCATE users, refresh_tokens, email_tokens, api_keys, customers, customer_refresh_tokens, customer_addresses, outbox_events, processed_events CASCADE',
  );
}

/** Headers the gateway adds for a caller. */
export function asActor(actor: Actor): Record<string, string> {
  const signed = signActor(actor, token);
  return {
    [HEADERS.internalToken]: token,
    [HEADERS.actor]: signed.header,
    [HEADERS.actorSignature]: signed.signature,
  };
}

/** The token in the last link emailed to `to`. */
export function tokenFromEmail(emails: Email[], to: string): string {
  const email = emails.findLast((e) => e.to === to);
  const match = email && /token=([^\s&]+)/.exec(email.text);
  if (!match) throw new Error(`No emailed token for ${to}`);
  return decodeURIComponent(match[1]!);
}
