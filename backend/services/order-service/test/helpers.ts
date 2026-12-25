import { createLogger, signActor } from '@dishpatch/common';
import {
  HEADERS,
  type Actor,
  type ApiKeyScope,
  type BranchLookup,
  type CartProblem,
  type CartValidation,
  type EventEnvelope,
  type OrgRole,
} from '@dishpatch/contracts';
import { buildApp, type AppDeps } from '../src/app.js';
import { createDb, type Db } from '../src/infra/db.js';
import { createInMemoryLiveOrders } from '../src/infra/live.js';
import { createFakeOrderPayments, type FakeOrderPayments } from './fake-payments.js';
import { createOrdersService, type OrdersService } from '../src/modules/orders/index.js';

export const token = 'test-internal-token-123';

export const ORG = '10000000-0000-4000-8000-000000000001';
export const OTHER_ORG = '10000000-0000-4000-8000-000000000002';
export const SOHO = '20000000-0000-4000-8000-000000000001';
export const CAMDEN = '20000000-0000-4000-8000-000000000002';
export const ELSEWHERE = '20000000-0000-4000-8000-000000000003';
export const PIZZA = '30000000-0000-4000-8000-000000000001';
export const SALAD = '30000000-0000-4000-8000-000000000002';
export const LARGE = '40000000-0000-4000-8000-000000000001';

/** Soho, London (51.5136, -0.1365); 3 km delivery. */
const branch = (id: string, organizationId: string, name: string): BranchLookup => ({
  id,
  organizationId,
  organizationName: organizationId === ORG ? 'Pasta Place' : 'Elsewhere Eats',
  name,
  timezone: 'Europe/London',
  active: true,
  location: { lat: 51.5136, lng: -0.1365 },
  deliveryRadiusKm: 3,
  // Elsewhere hasn't connected Stripe.
  stripeAccountId: organizationId === ORG ? 'acct_pasta' : null,
});

const MENU: Record<string, { name: string; priceMinor: number; prep: number }> = {
  [PIZZA]: { name: 'Margherita', priceMinor: 1000, prep: 15 },
  [SALAD]: { name: 'Salad', priceMinor: 700, prep: 5 },
};

export interface TestContext {
  app: ReturnType<typeof buildApp>;
  orders: OrdersService;
  db: Db;
  /** Items the fake menu reports sold out. */
  soldOut: Set<string>;
  /** Addresses (line1) the fake geocoder can't find. */
  unknownAddresses: Set<string>;
  clock: { now: Date | null };
  live: AppDeps['live'];
  payments: FakeOrderPayments;
}

/** The app with a real database and fakes for merchant-service and Redis pub/sub. */
export function setup(databaseUrl = 'postgresql://unused@localhost:1/none'): TestContext {
  const db = createDb(databaseUrl);
  const soldOut = new Set<string>();
  const unknownAddresses = new Set<string>();
  const clock = { now: null as Date | null };
  const branches = new Map([
    [SOHO, branch(SOHO, ORG, 'Soho')],
    [CAMDEN, branch(CAMDEN, ORG, 'Camden')],
    [ELSEWHERE, branch(ELSEWHERE, OTHER_ORG, 'Elsewhere')],
  ]);
  const live = createInMemoryLiveOrders();
  const payments = createFakeOrderPayments();
  const deps: AppDeps = {
    logger: createLogger({ service: 'test', level: 'silent' }),
    internalToken: token,
    db,
    events: { publish: async () => undefined, notify: () => undefined },
    live,
    payments,
    storefrontUrl: 'http://shop.test',
    merchant: {
      branch: async (id) => branches.get(id) ?? null,
      geocode: async (address) =>
        unknownAddresses.has(address.line1) ? null : { lat: 51.5145, lng: -0.13 },
      validateCart: async (cart): Promise<CartValidation> => {
        const problems: CartProblem[] = [];
        const lines = cart.items.flatMap((line, index) => {
          const item = MENU[line.itemId];
          if (!item) {
            problems.push({ line: index, code: 'ITEM_NOT_FOUND', message: 'Not on the menu' });
            return [];
          }
          if (soldOut.has(line.itemId)) {
            problems.push({
              line: index,
              code: 'ITEM_SOLD_OUT',
              message: `${item.name} is sold out`,
            });
          }
          const options = (line.optionIds ?? []).includes(LARGE)
            ? [{ id: LARGE, groupName: 'Size', name: 'Large', priceDeltaMinor: 300 }]
            : [];
          const unit = item.priceMinor + options.reduce((s, o) => s + o.priceDeltaMinor, 0);
          return [
            {
              itemId: line.itemId,
              name: item.name,
              quantity: line.quantity,
              unitPriceMinor: unit,
              options,
              lineTotalMinor: unit * line.quantity,
            },
          ];
        });
        return {
          organizationId: branches.get(cart.branchId)!.organizationId,
          valid: problems.length === 0,
          problems,
          currency: 'GBP',
          lines,
          subtotalMinor: lines.reduce((s, l) => s + l.lineTotalMinor, 0),
          prepTimeMinutes: Math.max(...cart.items.map((l) => MENU[l.itemId]?.prep ?? 0)),
          menuVersion: 7,
        };
      },
    },
    now: () => clock.now ?? new Date(),
    devRoutes: true,
  };
  const orders = createOrdersService(deps);
  return {
    app: buildApp(deps, orders),
    orders,
    db,
    soldOut,
    unknownAddresses,
    clock,
    live,
    payments,
  };
}

export async function resetDatabase(db: Db) {
  await db.$executeRawUnsafe(
    `TRUNCATE orders, order_items, order_transitions, branch_order_settings, order_counters, reviews, dish_ratings,
       outbox_events, processed_events CASCADE`,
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

/** Headers the gateway adds for a member of an organization. */
export function asMember(
  role: OrgRole,
  branchId: string | null = null,
  organizationId = ORG,
): Record<string, string> {
  return signed({
    kind: 'user',
    userId: '00000000-0000-4000-8000-0000000000aa',
    sessionId: 'session',
    email: 'member@example.com',
    name: role === 'branch_staff' ? 'Sam' : 'Olivia',
    emailVerified: true,
    platformRole: null,
    organization: { id: organizationId, role, branchId },
  });
}

/** Headers the gateway adds for a partner API key. */
export function asApiKey(scopes: ApiKeyScope[], organizationId = ORG): Record<string, string> {
  return signed({
    kind: 'api_key',
    apiKeyId: '00000000-0000-4000-8000-0000000000bb',
    scopes,
    organization: { id: organizationId, role: null, branchId: null },
  });
}

export const anonymous = { [HEADERS.internalToken]: token };

/** A signed-in storefront customer. */
export function asCustomer(
  customerId = '00000000-0000-4000-8000-0000000000cc',
  name = 'Cara',
): Record<string, string> {
  return signed({
    kind: 'customer',
    customerId,
    sessionId: 'customer-session',
    email: 'cara@example.com',
    name,
    organization: null,
  });
}

/** Event types in the outbox, oldest first. */
export async function outboxTypes(db: Db) {
  const rows = await db.outboxEvent.findMany({ orderBy: { createdAt: 'asc' } });
  return rows.map((row) => row.eventType);
}

export async function outboxEvents(db: Db): Promise<EventEnvelope[]> {
  const rows = await db.outboxEvent.findMany({ orderBy: { createdAt: 'asc' } });
  return rows.map((row) => row.envelope as unknown as EventEnvelope);
}
