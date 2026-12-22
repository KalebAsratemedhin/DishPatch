import { createLogger, signActor, type Email } from '@dishpatch/common';
import type { Redis } from '@dishpatch/cache';
import {
  entitlementsOf,
  HEADERS,
  type Actor,
  type BranchLookup,
  type EventEnvelope,
  type OrgRole,
} from '@dishpatch/contracts';
import { buildApp } from '../src/app.js';
import { createDb, type Db } from '../src/infra/db.js';
import { createAnalytics } from '../src/modules/analytics/index.js';
import { createNotifications } from '../src/modules/notifications/index.js';

export const token = 'test-internal-token-123';
export const WEBHOOK_SECRET = 'webhook-secret-0123456789';
export const ORG = '10000000-0000-4000-8000-000000000001';
export const SOHO = '20000000-0000-4000-8000-000000000001';
export const CAMDEN = '20000000-0000-4000-8000-000000000002';

export function setup(databaseUrl = 'postgresql://unused@localhost:1/none') {
  const db = createDb(databaseUrl);
  const logger = createLogger({ service: 'test', level: 'silent' });
  const published: EventEnvelope[] = [];
  const emails: Email[] = [];
  /** Set to make the email provider fail. */
  const provider = { error: null as string | null };
  const clock = { now: new Date('2027-01-11T12:00:00Z') };
  const branch: BranchLookup = {
    id: SOHO,
    organizationId: ORG,
    organizationName: 'Pasta Place',
    name: 'Soho',
    timezone: 'Europe/Paris',
    active: true,
    location: { lat: 51.5136, lng: -0.1365 },
    deliveryRadiusKm: 3,
    address: { line1: '1 Greek St', line2: null, city: 'London', postalCode: null, country: 'UK' },
    phone: '+44 20 0000 0000',
  };
  const events = {
    publish: async (list: EventEnvelope[]) => void published.push(...list),
    notify: () => undefined,
  };
  /** The plan's reports. */
  const plan = { analytics: 'advanced' as 'basic' | 'advanced' };
  const merchant = {
    branch: async (id: string) =>
      id === SOHO
        ? branch
        : id === CAMDEN
          ? { ...branch, id: CAMDEN, name: '=Camden', timezone: 'America/New_York' }
          : null,
    entitlements: async () => ({ ...entitlementsOf('growth', 'active'), ...plan }),
  };
  // No cache: every report is fresh.
  const redis = {
    get: async () => null,
    set: async () => 'OK',
  } as unknown as Redis;
  const analytics = createAnalytics({ db, merchant, redis, logger, now: () => clock.now });
  const notifications = createNotifications({
    db,
    events,
    logger,
    merchant,
    mailer: {
      send: async (email) => {
        if (provider.error) throw new Error(provider.error);
        emails.push(email);
        return { messageId: `<${emails.length}@brevo>` };
      },
    },
    appUrl: 'https://app.example.com/',
    webhookSecret: WEBHOOK_SECRET,
    now: () => clock.now,
  });
  const app = buildApp(
    { logger, internalToken: token, devRoutes: true, events },
    notifications,
    analytics,
  );
  return {
    app,
    db,
    logger,
    merchant,
    analytics,
    plan,
    notifications,
    published,
    emails,
    provider,
    clock,
  };
}

export async function resetDatabase(db: Db) {
  await db.$executeRawUnsafe(
    `TRUNCATE notifications.messages, notifications.account_messages, notifications.orders, notifications.settings,
       notifications.alerts, notifications.alert_reads, analytics.branches,
       analytics.zones, analytics.orders, analytics.shift_work, analytics.dirty_days,
       analytics.hourly_rollups, public.outbox_events,
       public.processed_events CASCADE`,
  );
}

function signed(actor: Actor): Record<string, string> {
  const s = signActor(actor, token);
  return {
    [HEADERS.internalToken]: token,
    [HEADERS.actor]: s.header,
    [HEADERS.actorSignature]: s.signature,
  };
}

const person = {
  kind: 'user' as const,
  userId: '00000000-0000-4000-8000-000000000001',
  sessionId: 'session',
  email: 'olive@example.com',
  name: 'Olive Owner',
  emailVerified: true,
};
export const asMember = (role: OrgRole, branchId: string | null = null, id = ORG) =>
  signed({ ...person, platformRole: null, organization: { id, role, branchId } });
export const asOps = () =>
  signed({ ...person, platformRole: 'ops_dispatcher', organization: null });
