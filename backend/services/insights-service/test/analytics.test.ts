import {
  BILLING_CURRENCY,
  createEvent,
  deliveryAssigned,
  deliveryCompleted,
  deliveryCreated,
  orderAccepted,
  orderCreated,
  orderStatusChanged,
  ratingSubmitted,
  shiftEnded,
  shiftStarted,
  usageRecorded,
  type EventEnvelope,
  type MerchantReport,
  type OpsReport,
  type OrderStatus,
} from '@dishpatch/contracts';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { toCsv } from '../src/modules/analytics/csv.js';
import { importHistory } from '../src/modules/analytics/index.js';
import { localTime } from '../src/modules/analytics/local-time.js';
import { asMember, asOps, CAMDEN, ORG, resetDatabase, setup, SOHO } from './helpers.js';

const databaseUrl = inject('databaseUrl');

describe('local time', () => {
  it('follows the clock on the wall, daylight saving included', () => {
    expect(localTime(new Date('2027-01-11T23:30:00Z'), 'Europe/Paris')).toEqual({
      date: new Date('2027-01-12T00:00:00Z'),
      hour: 0,
    });
    expect(localTime(new Date('2027-07-11T12:00:00Z'), 'Europe/Paris').hour).toBe(14);
    expect(localTime(new Date('2027-07-11T12:00:00Z'), 'Not/AZone').hour).toBe(12);
  });
});

describe('csv', () => {
  it('quotes fields and defuses formulas', () => {
    expect(toCsv(['a'], [['=1+1'], ['x,"y"'], [-5], [null]])).toBe(
      '\uFEFFa\r\n\'=1+1\r\n"x,""y"""\r\n-5\r\n\r\n',
    );
  });
});

describe.skipIf(!databaseUrl)('analytics (database)', () => {
  const ctx = setup(databaseUrl ?? undefined);
  const api = () => request(ctx.app);
  const owner = asMember('org_owner');
  const ZONE = '70000000-0000-4000-8000-000000000001';
  const COURIER = '80000000-0000-4000-8000-000000000001';
  const SHIFT = '90000000-0000-4000-8000-000000000001';
  const meta = { producer: 'test' };
  const NOON = new Date('2027-01-11T12:00:00Z'); // a Monday
  const iso = (minutes: number, base = NOON) =>
    new Date(base.getTime() + minutes * 60_000).toISOString();
  const orderId = (n: number) => `50000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

  beforeEach(async () => {
    await ctx.analytics.refresh();
    await resetDatabase(ctx.db);
    ctx.clock.now = new Date('2027-01-12T12:00:00Z');
    ctx.plan.analytics = 'advanced';
  });
  afterAll(() => ctx.db.$disconnect());

  interface Story {
    n: number;
    branchId?: string;
    total?: number;
    base?: Date;
    /** Minutes after the promised time it arrives. */
    lateBy?: number;
    fee?: number;
    channel?: string;
    currency?: string;
  }

  function ordered({
    n,
    branchId = SOHO,
    total = 2000,
    base = NOON,
    channel = 'web',
    currency = 'GBP',
    fulfillment = 'delivery',
  }: Story & { fulfillment?: 'delivery' | 'pickup' }) {
    const ref = { orderId: orderId(n), organizationId: ORG, branchId, number: n };
    const created = createEvent(
      orderCreated,
      {
        ...ref,
        channel,
        status: 'received',
        fulfillment,
        customer: { name: 'Cara', phone: null, email: null },
        deliveryAddress: null,
        items: [],
        currency,
        subtotalMinor: total,
        totalMinor: total,
        prepTimeMinutes: 15,
        createdAt: iso(0, base),
      },
      meta,
    );
    const moved = (from: OrderStatus, to: OrderStatus, minutes: number) =>
      createEvent(
        orderStatusChanged,
        { ...ref, from, to, reason: null, at: iso(minutes, base) },
        meta,
      );
    const accepted = createEvent(
      orderAccepted,
      { ...ref, fulfillment, prepTimeMinutes: 15, readyAt: iso(17, base) },
      meta,
    );
    return { ref, created, accepted, moved };
  }

  /** Every event of an order delivered by a courier 40 minutes (+ lateBy) after it was placed. */
  function delivered(story: Story): EventEnvelope[] {
    const { base = NOON, n, lateBy = 0, fee = 299 } = story;
    const { ref, created, accepted, moved } = ordered(story);
    const { number: _number, ...plain } = ref;
    const d = { ...plain, deliveryId: `60000000-0000-4000-8000-${String(n).padStart(12, '0')}` };
    const who = { courierId: COURIER, courierName: 'Ada' };
    const done = 40 + lateBy;
    return [
      created,
      moved('received', 'accepted', 2),
      accepted,
      createEvent(
        deliveryCreated,
        {
          ...d,
          zoneId: ZONE,
          zoneName: 'Central',
          zoneTimezone: 'Europe/Paris',
          readyAt: iso(17, base),
        },
        meta,
      ),
      {
        ...createEvent(
          deliveryAssigned,
          {
            ...d,
            ...who,
            courierPhone: '1',
            vehicle: 'bicycle',
            pickupEtaAt: iso(17, base),
            dropoffEtaAt: iso(40, base),
            manual: false,
          },
          meta,
        ),
        occurredAt: iso(10, base),
      },
      moved('accepted', 'ready_for_pickup', 20),
      moved('ready_for_pickup', 'picked_up', 22),
      createEvent(
        deliveryCompleted,
        {
          ...d,
          ...who,
          at: iso(done, base),
          hasProof: true,
          durationSeconds: 1000,
          distanceKm: 2,
        },
        meta,
      ),
      moved('picked_up', 'delivered', done),
      createEvent(
        usageRecorded,
        { ...d, completedAt: iso(done, base), feeMinor: fee, surchargeMinor: 50, currency: 'GBP' },
        meta,
      ),
    ];
  }

  async function receive(...events: EventEnvelope[]) {
    for (const event of events) await ctx.analytics.handle(event);
  }
  const report = async (query = 'from=2027-01-11&to=2027-01-11', as = owner) => {
    await ctx.analytics.refresh();
    return (await api().get(`/analytics/report?${query}`).set(as).expect(200))
      .body as MerchantReport;
  };

  it('compares branches over a range, and the figures match the orders and fees behind them', async () => {
    const pickup = ordered({ n: 3, total: 1500, channel: 'phone', fulfillment: 'pickup' });
    const rejected = ordered({ n: 4, total: 9900 });
    await receive(
      ...delivered({ n: 1, total: 2000 }),
      ...delivered({ n: 2, total: 3000, lateBy: 10, branchId: CAMDEN, fee: 199 }),
      pickup.created,
      pickup.accepted,
      pickup.moved('received', 'accepted', 2),
      pickup.moved('accepted', 'ready_for_pickup', 30), // promised at 17
      pickup.moved('ready_for_pickup', 'picked_up', 35),
      rejected.created,
      rejected.moved('received', 'rejected', 1),
      ...delivered({ n: 5, total: 700, base: new Date('2027-01-10T12:00:00Z') }), // the day before
    );
    const r = await report();
    expect(r.totals).toMatchObject({
      orders: 4,
      completed: 3,
      rejected: 1,
      revenueMinor: 6500,
      averageOrderMinor: 2167,
      deliveryMinutes: 45, // 40 and 50
      courierDeliveries: 2,
      onTimeRate: 0.5,
      prepOnTimeRate: 0.6667,
    });
    expect(r.previous).toMatchObject({ orders: 1, revenueMinor: 700 });
    expect(r.fees).toEqual({
      feesMinor: 498,
      surchargesMinor: 100,
      deliveries: 2,
      currency: BILLING_CURRENCY,
    });
    expect(r.branches).toEqual([
      expect.objectContaining({ branchId: CAMDEN, orders: 1, revenueMinor: 3000, onTimeRate: 0 }),
      expect.objectContaining({ branchId: SOHO, name: 'Soho', orders: 3, revenueMinor: 3500 }),
    ]);
    expect(r.channels.map((c) => [c.channel, c.orders])).toEqual([
      ['web', 3],
      ['phone', 1],
    ]);
    // Noon in London is 13:00 in Paris and 7:00 in New York; Monday either way.
    expect(r.hours).toEqual([
      { weekday: 1, hour: 7, orders: 1 },
      { weekday: 1, hour: 13, orders: 3 },
    ]);
    expect(r.deliveryTimes).toEqual([0, 0, 0, 1, 1, 0]);

    const week = await report('from=2027-01-05&to=2027-01-11');
    expect(week.days).toHaveLength(7);
    expect(week.days.map((d) => d.orders)).toEqual([0, 0, 0, 0, 0, 1, 4]);
    for (const key of ['orders', 'completed', 'revenueMinor'] as const) {
      const sum = (rows: { [k in typeof key]: number }[]) => rows.reduce((s, x) => s + x[key], 0);
      expect(sum(week.days)).toBe(week.totals[key]);
      expect(sum(week.branches)).toBe(week.totals[key]);
      expect(sum(week.channels)).toBe(week.totals[key]);
    }
  });

  it('comes to the same whatever order events arrive in, and however often', async () => {
    const events = delivered({ n: 1, lateBy: 3 });
    await receive(...events);
    const inOrder = await report();
    expect(inOrder.totals).toMatchObject({ orders: 1, completed: 1, onTimeRate: 1 });

    await resetDatabase(ctx.db);
    await receive(...events.slice(1).reverse());
    expect((await report()).totals.orders).toBe(0); // not before it is known to be placed
    await receive(events[0]!, ...events);
    expect(await report()).toEqual(inOrder);
  });

  it('counts changes that come after a day was summed up, and the latest rating', async () => {
    await receive(...delivered({ n: 1 }));
    expect((await report()).totals).toMatchObject({ rating: null, ratings: 0 });
    const { ref } = ordered({ n: 1 });
    const rated = (rating: number, minutes: number) =>
      createEvent(
        ratingSubmitted,
        { ...ref, rating, courierRating: null, hasComment: false, at: iso(minutes) },
        meta,
      );
    await receive(rated(5, 90), rated(2, 80));
    expect((await report()).totals).toMatchObject({ rating: 5, ratings: 1 });

    // Changed from a later order: still one rating.
    await receive(
      ...delivered({ n: 2 }),
      createEvent(
        ratingSubmitted,
        {
          ...ordered({ n: 2 }).ref,
          rating: 3,
          courierRating: null,
          ratedOrder: { orderId: ref.orderId, branchId: ref.branchId },
          hasComment: false,
          at: iso(100),
        },
        meta,
      ),
    );
    expect((await report()).totals).toMatchObject({ rating: 3, ratings: 1 });
  });

  it('keeps currencies apart', async () => {
    await receive(
      ...delivered({ n: 1, total: 1000 }),
      ...delivered({ n: 2, total: 1000 }),
      ...delivered({ n: 3, total: 5000, currency: 'JPY' }),
    );
    const r = await report();
    expect(r).toMatchObject({ currency: 'GBP', otherCurrencies: ['JPY'] });
    expect(r.totals).toMatchObject({ orders: 3, revenueMinor: 2000, averageOrderMinor: 1000 });
    const csv = await api()
      .get('/analytics/export.csv?from=2027-01-11&to=2027-01-11')
      .set(owner)
      .expect(200);
    const lines = csv.text.trim().split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines.find((l) => l.includes('JPY'))).toMatch(
      /^2027-01-11,Soho,JPY,1,1,0,0,0,5000,5000,/,
    );
    expect(lines.find((l) => l.includes('GBP'))).toMatch(/,2,2,0,0,0,20,10,.*,5.98,1$/);
  });

  it('shows managers their own branch without fees, and staff nothing', async () => {
    await receive(...delivered({ n: 1 }), ...delivered({ n: 2, branchId: CAMDEN }));
    const manager = asMember('branch_manager', SOHO);
    const r = await report(undefined, manager);
    expect(r.branches.map((b) => b.branchId)).toEqual([SOHO]);
    expect(r).toMatchObject({ fees: null, totals: { orders: 1 } });
    const range = 'from=2027-01-11&to=2027-01-11';
    const get = (path: string, as: Record<string, string>) => api().get(path).set(as);
    await get(`/analytics/report?${range}&branchId=${CAMDEN}`, manager).expect(403);
    await get(`/analytics/report?${range}`, asMember('branch_manager')).expect(403);
    await get(`/analytics/report?${range}`, asMember('branch_staff', SOHO)).expect(403);
    await get(`/ops/analytics/report?${range}`, owner).expect(403);
    const csv = await get(`/analytics/export.csv?${range}`, manager).expect(200);
    expect(csv.text).not.toMatch(/fees|Camden/);

    // Another restaurant's branch is not found among theirs.
    const other = asMember('org_owner', null, '10000000-0000-4000-8000-000000000009');
    expect((await report(`${range}&branchId=${SOHO}`, other)).totals.orders).toBe(0);
  });

  it('limits basic plans, and refuses impossible ranges', async () => {
    ctx.plan.analytics = 'basic';
    await receive(...delivered({ n: 1 }));
    expect(await report()).toMatchObject({
      analytics: 'basic',
      hours: null,
      deliveryTimes: null,
      totals: { orders: 1 },
    });
    const get = (path: string) => api().get(path).set(owner);
    const old = await get('/analytics/report?from=2026-11-01&to=2026-11-30').expect(403);
    expect(old.body.error.code).toBe('PLAN_LIMIT');
    await get('/analytics/export.csv?from=2027-01-11&to=2027-01-11').expect(403);
    await get('/analytics/report?from=2027-01-11&to=2027-01-10').expect(400);
    await get('/analytics/report?from=2025-01-01&to=2027-01-10').expect(400);
  });

  it('shows ops zones, couriers’ use of their time, and the busiest restaurants', async () => {
    const shift = { shiftId: SHIFT, courierId: COURIER, zoneId: ZONE };
    await receive(
      // The end first: it can overtake the start.
      createEvent(shiftEnded, { ...shift, at: iso(100), automatic: false }, meta),
      createEvent(
        shiftStarted,
        { ...shift, zoneName: 'Central', zoneTimezone: 'Europe/Paris', at: iso(0) },
        meta,
      ),
      ...delivered({ n: 1 }), // busy from 10 to 40
    );
    await ctx.analytics.refresh();
    const { body } = await api()
      .get('/ops/analytics/report?from=2027-01-11&to=2027-01-11')
      .set(asOps())
      .expect(200);
    const r = body as OpsReport;
    expect(r.totals).toMatchObject({
      dispatched: 1,
      unassigned: 0,
      busyHours: 0.5,
      utilization: 0.3,
    });
    expect(r.zones).toEqual([
      expect.objectContaining({ name: 'Central', orders: 1, courierHours: 1.7, utilization: 0.3 }),
    ]);
    expect(r.restaurants).toEqual([expect.objectContaining({ name: 'Pasta Place', orders: 1 })]);
  });

  it('imports history once, next to what events already told', async () => {
    await receive(...delivered({ n: 1 }).slice(5)); // analytics was deployed mid-order
    const at = (n: number) => ({ orderId: orderId(n), organizationId: ORG, branchId: SOHO });
    const order = (n: number, status: string, completedAt: string | null) => ({
      ...at(n),
      channel: 'web',
      fulfillment: 'delivery',
      status,
      currency: 'GBP',
      totalMinor: 2000,
      createdAt: iso(0),
      acceptedAt: iso(2),
      promisedReadyAt: iso(17),
      readyAt: iso(20),
      completedAt,
      rating: 4,
      ratedAt: iso(60),
    });
    const zone = { id: ZONE, name: 'Central', timezone: 'Europe/Paris' };
    const delivery = (n: number) => ({
      ...at(n),
      zone,
      courierId: COURIER,
      assignedAt: iso(10),
      endedAt: iso(40),
      delivered: true,
      unassigned: false,
    });
    const pages: Record<string, unknown[][]> = {
      orders: [[order(1, 'delivered', iso(40))], [order(2, 'delivered', iso(40))]],
      deliveries: [[delivery(1), delivery(2)]],
      shifts: [
        [{ shiftId: SHIFT, courierId: COURIER, zone, startedAt: iso(0), endedAt: iso(120) }],
      ],
      usage: [[{ ...at(2), feeMinor: 299, surchargeMinor: 0 }]],
    };
    const serve = async <T>(path: string) => {
      const [, name, after] = /analytics\/(\w+)\?limit=500(?:&after=(\d+))?/.exec(path)!;
      const i = Number(after ?? 0);
      const all = pages[name!]!;
      return { rows: all[i], next: i + 1 < all.length ? String(i + 1) : null } as T;
    };
    const run = () =>
      importHistory({
        db: ctx.db,
        merchant: ctx.merchant,
        logger: ctx.logger,
        services: { orders: serve, merchant: serve, logistics: serve },
      });
    expect(await run()).toMatchObject({ orders: 2, deliveries: 2, shifts: 1, usage: 1 });
    const first = await report();
    expect(first.totals).toMatchObject({
      orders: 2,
      completed: 2,
      revenueMinor: 4000,
      deliveryMinutes: 40,
      rating: 4,
      ratings: 2,
    });
    expect(first.fees).toMatchObject({ feesMinor: 598, deliveries: 2 });
    await run();
    expect(await report()).toEqual(first);
  });
});
