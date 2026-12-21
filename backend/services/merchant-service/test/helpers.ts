import { createLogger, signActor, type Email } from '@dishpatch/common';
import {
  HEADERS,
  type Actor,
  type EventEnvelope,
  type OrgRole,
  type PlatformRole,
} from '@dishpatch/contracts';
import { buildApp, type AppDeps } from '../src/app.js';
import { createOrganizationServices } from '../src/modules/organization/index.js';
import { createDb, type Db } from '../src/infra/db.js';

export const token = 'test-internal-token-123';

export interface TestContext {
  app: ReturnType<typeof buildApp>;
  /** The module's use cases, for testing business rules without HTTP. */
  services: ReturnType<typeof createOrganizationServices>;
  db: Db;
  emails: Email[];
  published: EventEnvelope[];
  forgottenMemberships: string[];
  /** Addresses the fake geocoder can't find. */
  unknownAddresses: Set<string>;
  /** Users the fake lookup limiter refuses. */
  limitedUsers: Set<string>;
}

/** The app with a real database and in-memory stand-ins for email, Redis, geocoding and the broker. */
export function setup(databaseUrl = 'postgresql://unused@localhost:1/none'): TestContext {
  const db = createDb(databaseUrl);
  const ctx = {
    db,
    emails: [] as Email[],
    published: [] as EventEnvelope[],
    forgottenMemberships: [] as string[],
    unknownAddresses: new Set<string>(),
    limitedUsers: new Set<string>(),
  };
  const deps: AppDeps = {
    logger: createLogger({ service: 'test', level: 'silent' }),
    internalToken: token,
    db,
    events: {
      publish: async (events) => void ctx.published.push(...events),
      notify: () => undefined,
    },
    geocoder: {
      geocode: async (address) =>
        ctx.unknownAddresses.has(address.line1) ? null : { lat: 51.5072, lng: -0.1276 },
      search: async (query) =>
        ctx.unknownAddresses.has(query)
          ? []
          : [
              {
                label: `${query}, London, United Kingdom`,
                address: { line1: query, city: 'London', country: 'United Kingdom' },
                location: { lat: 51.5072, lng: -0.1276 },
              },
            ],
      reverse: async (point) =>
        point.lat === 0 && point.lng === 0
          ? null
          : {
              label: '10 Greek Street, London, United Kingdom',
              address: { line1: '10 Greek Street', city: 'London', country: 'United Kingdom' },
              location: point,
            },
    },
    lookupLimiter: { allow: async (userId) => !ctx.limitedUsers.has(userId) },
    mailer: { send: async (email) => void ctx.emails.push(email) },
    membershipCache: {
      forget: async (userId, organizationId) =>
        void ctx.forgottenMemberships.push(`${userId}:${organizationId}`),
    },
    appUrl: 'http://app.test',
    devRoutes: true,
  };
  return { ...ctx, app: buildApp(deps), services: createOrganizationServices(deps) };
}

export async function resetDatabase(db: Db) {
  await db.$executeRawUnsafe(
    `TRUNCATE organization.organizations, organization.branches, organization.service_hours,
       organization.memberships, organization.invitations, outbox_events, processed_events CASCADE`,
  );
}

export interface TestUser {
  userId: string;
  email: string;
  name: string;
}

let next = 0;
export function user(name: string): TestUser {
  next += 1;
  const n = String(next).padStart(12, '0');
  return {
    userId: `00000000-0000-4000-8000-${n}`,
    email: `${name.toLowerCase()}@example.com`,
    name,
  };
}

/** Headers the gateway adds for a user, optionally acting in an organization. */
export function as(
  who: TestUser,
  organization?: { id: string; role: OrgRole | null; branchId?: string | null },
  platformRole: PlatformRole | null = null,
): Record<string, string> {
  const actor: Actor = {
    kind: 'user',
    userId: who.userId,
    sessionId: 'session',
    email: who.email,
    name: who.name,
    emailVerified: true,
    platformRole,
    organization: organization
      ? { id: organization.id, role: organization.role, branchId: organization.branchId ?? null }
      : null,
  };
  const signed = signActor(actor, token);
  return {
    [HEADERS.internalToken]: token,
    [HEADERS.actor]: signed.header,
    [HEADERS.actorSignature]: signed.signature,
  };
}

export function tokenFromInvitation(emails: Email[], to: string): string {
  const email = emails.findLast((e) => e.to === to);
  const match = email && /\/invite\/([^\s]+)/.exec(email.text);
  if (!match) throw new Error(`No invitation emailed to ${to}`);
  return decodeURIComponent(match[1]!);
}
