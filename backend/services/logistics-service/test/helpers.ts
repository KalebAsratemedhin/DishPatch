import { createLogger, signActor } from '@dishpatch/common';
import { HEADERS, type Actor, type EventEnvelope, type PlatformRole } from '@dishpatch/contracts';
import { buildApp } from '../src/app.js';
import { createDb, type Db } from '../src/infra/db.js';
import type { BranchLookup } from '@dishpatch/contracts';
import { createCloudinaryDocuments } from '../src/infra/documents.js';
import { createMemoryLiveDeliveries } from '../src/infra/live.js';
import {
  createMemoryLocations,
  createMemoryLocks,
  type CourierLocations,
} from '../src/infra/locations.js';
import type { Routing } from '../src/infra/routing.js';
import { createDispatch, type Dispatch } from '../src/modules/dispatch/index.js';
import { createTracking, type Tracking } from '../src/modules/tracking/index.js';
import { createWorkforce, type Workforce } from '../src/modules/workforce/index.js';

export const token = 'test-internal-token-123';

export interface TestContext {
  app: ReturnType<typeof buildApp>;
  db: Db;
  workforce: Workforce;
  dispatch: Dispatch;
  tracking: Tracking;
  locations: CourierLocations;
  /** Branches the fake merchant knows. */
  branches: Map<string, BranchLookup>;
  /** Road answers: null means "router unavailable" (the estimate is used). */
  routing: { seconds: number | null };
  clock: { now: Date | null };
  published: EventEnvelope[];
}

export function setup(databaseUrl = 'postgresql://unused@localhost:1/none'): TestContext {
  const db = createDb(databaseUrl);
  const clock = { now: null as Date | null };
  const published: EventEnvelope[] = [];
  const now = () => clock.now ?? new Date();
  const deps = {
    logger: createLogger({ service: 'test', level: 'silent' }),
    internalToken: token,
    db,
    events: {
      publish: async (events: EventEnvelope[]) => {
        published.push(...events);
      },
      notify: () => undefined,
    },
    documents: createCloudinaryDocuments(
      { cloudName: 'demo', apiKey: 'key', apiSecret: 'secret' },
      () => now().getTime(),
    ),
    devRoutes: true,
    now,
  };
  const branches = new Map<string, BranchLookup>();
  const road = { seconds: null as number | null };
  const routing: Routing = {
    toOne: async (sources) =>
      sources.map(() => (road.seconds === null ? null : { seconds: road.seconds, meters: 1000 })),
    route: async () => (road.seconds === null ? null : { seconds: road.seconds, meters: 1000 }),
  };
  const locations = createMemoryLocations();
  const live = createMemoryLiveDeliveries();
  const dispatch = createDispatch({
    ...deps,
    routing,
    locations,
    locks: createMemoryLocks(),
    live,
    merchant: { branch: async (id) => branches.get(id) ?? null },
  });
  const tracking = createTracking({ ...deps, dispatch, live, locations });
  const workforce = createWorkforce({ ...deps, dispatch });
  return {
    app: buildApp(deps, workforce, dispatch, tracking),
    db,
    workforce,
    dispatch,
    tracking,
    locations,
    branches,
    routing: road,
    clock,
    published,
  };
}

export async function resetDatabase(db: Db) {
  await db.$executeRawUnsafe(
    `TRUNCATE tracking.trail_points, dispatch.delivery_offers, dispatch.delivery_status_changes, dispatch.deliveries,
       dispatch.dispatch_settings, dispatch.eta_factors, workforce.shift_assignments, workforce.shifts, workforce.shift_templates,
       workforce.courier_documents, workforce.courier_status_changes, workforce.couriers,
       workforce.zones, public.outbox_events, public.processed_events CASCADE`,
  );
}

const signed = (actor: Actor) => {
  const s = signActor(actor, token);
  return {
    [HEADERS.internalToken]: token,
    [HEADERS.actor]: s.header,
    [HEADERS.actorSignature]: s.signature,
  };
};

/** Headers the gateway adds for a signed-in user (an applicant, a courier, ops staff). */
export function asUser(
  userId: string,
  name: string,
  platformRole: PlatformRole | null = null,
): Record<string, string> {
  return signed({
    kind: 'user',
    userId,
    sessionId: 'session',
    email: `${name.toLowerCase().replace(/\s+/g, '.')}@example.com`,
    name,
    emailVerified: true,
    platformRole,
    organization: null,
  });
}

export const asOps = () =>
  asUser('00000000-0000-4000-8000-00000000000f', 'Olu Ops', 'ops_dispatcher');

/** Event types in the outbox, oldest first. */
export async function outboxTypes(db: Db) {
  const rows = await db.outboxEvent.findMany({ orderBy: { createdAt: 'asc' } });
  return rows.map((row) => row.eventType);
}
