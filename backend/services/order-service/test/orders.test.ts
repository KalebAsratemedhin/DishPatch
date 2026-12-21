import type { AddressInfo } from 'node:net';
import type { Order } from '@dishpatch/contracts';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, inject, it } from 'vitest';
import {
  anonymous,
  asApiKey,
  asCustomer,
  asMember,
  CAMDEN,
  ELSEWHERE,
  LARGE,
  outboxEvents,
  outboxTypes,
  PIZZA,
  resetDatabase,
  SALAD,
  setup,
  SOHO,
} from './helpers.js';

const databaseUrl = inject('databaseUrl');

const pickup = (overrides: object = {}) => ({
  fulfillment: 'pickup',
  customer: { name: 'Ada', phone: '+44 20 0000 0000', email: 'ada@example.com' },
  items: [{ itemId: PIZZA, quantity: 2, optionIds: [LARGE] }],
  ...overrides,
});

const delivery = (overrides: object = {}) =>
  pickup({
    fulfillment: 'delivery',
    deliveryAddress: {
      line1: '12 Greek Street',
      city: 'London',
      country: 'United Kingdom',
      instructions: 'Ring twice',
    },
    ...overrides,
  });

/** Reads Server-Sent Events from the order stream until `count` orders arrived. */
async function streamOrders(
  baseUrl: string,
  headers: Record<string, string>,
  query = '',
): Promise<{ next: (count: number) => Promise<Order[]>; close: () => void }> {
  const controller = new AbortController();
  const response = await fetch(`${baseUrl}/orders/stream${query}`, {
    headers,
    signal: controller.signal,
  });
  expect(response.headers.get('content-type')).toContain('text/event-stream');
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const received: Order[] = [];
  return {
    async next(count) {
      while (received.length < count) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let end;
        while ((end = buffer.indexOf('\n\n')) >= 0) {
          const chunk = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const data = /^event: order\ndata: (.*)$/m.exec(chunk)?.[1];
          if (data) received.push((JSON.parse(data) as { order: Order }).order);
        }
      }
      return received.splice(0, count);
    },
    close: () => controller.abort(),
  };
}

describe.skipIf(!databaseUrl)('orders (database)', () => {
  const ctx = setup(databaseUrl ?? undefined);
  const api = () => request(ctx.app);
  const owner = asMember('org_owner');
  const staff = asMember('branch_staff', SOHO);

  beforeEach(async () => {
    await resetDatabase(ctx.db);
    ctx.soldOut.clear();
    ctx.unknownAddresses.clear();
    ctx.clock.now = null;
  });
  afterAll(() => ctx.db.$disconnect());

  it('shows API and partner-webhook orders on the board live, through their whole lifecycle', async () => {
    const server = ctx.app.listen(0);
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const board = await streamOrders(baseUrl, staff, `?branchId=${SOHO}`);
    try {
      // 1. The public ordering API (the restaurant's website).
      const web = await api()
        .post(`/public/branches/${SOHO}/orders`)
        .set(anonymous)
        .send(delivery({ channel: 'web' }))
        .expect(201);
      expect(web.body).toMatchObject({ number: 1, status: 'received', totalMinor: 2600 });

      // 2. A partner webhook in its own format, with an API key.
      const partner = await api()
        .post('/partners/generic-webhook/orders')
        .set(asApiKey(['orders:write']))
        .send({
          order_id: 'P-123',
          store_id: SOHO,
          type: 'pickup',
          customer: { name: 'Grace', email: 'grace@example.com' },
          lines: [{ item_id: SALAD, qty: 1 }],
        })
        .expect(201);
      expect(partner.body.number).toBe(2);

      const [first, second] = await board.next(2);
      expect(first).toMatchObject({ id: web.body.id, channel: 'web', status: 'received' });
      expect(second).toMatchObject({
        id: partner.body.id,
        channel: 'partner:generic-webhook',
        externalRef: 'P-123',
      });

      // Both progress through the lifecycle, each step pushed to the board.
      for (const to of ['accepted', 'preparing', 'ready_for_pickup', 'picked_up', 'delivered']) {
        await api().post(`/orders/${web.body.id}/transitions`).set(staff).send({ to }).expect(200);
        const [pushed] = await board.next(1);
        expect(pushed).toMatchObject({ id: web.body.id, status: to });
      }
      for (const to of ['accepted', 'ready_for_pickup', 'picked_up']) {
        await api()
          .post(`/orders/${partner.body.id}/transitions`)
          .set(staff)
          .send({ to })
          .expect(200);
        expect((await board.next(1))[0]).toMatchObject({ id: partner.body.id, status: to });
      }
    } finally {
      board.close();
      server.close();
    }

    // Every transition is audited…
    const detail = await api()
      .get(`/orders/${(await firstOrder()).id}`)
      .set(owner)
      .expect(200);
    expect(
      detail.body.history.map((h: { from: string | null; to: string }) => [h.from, h.to]),
    ).toEqual([
      [null, 'received'],
      ['received', 'accepted'],
      ['accepted', 'preparing'],
      ['preparing', 'ready_for_pickup'],
      ['ready_for_pickup', 'picked_up'],
      ['picked_up', 'delivered'],
    ]);
    expect(detail.body.history[1].actor).toMatchObject({ kind: 'user', name: 'Sam' });
    expect(detail.body.history[0].actor).toMatchObject({ kind: 'customer', name: 'Ada' });

    // …and emitted as events.
    const types = await outboxTypes(ctx.db);
    expect(types.filter((t) => t === 'order.created')).toHaveLength(2);
    expect(types.filter((t) => t === 'order.status_changed')).toHaveLength(8);
    expect(types.filter((t) => t === 'order.accepted')).toHaveLength(2);
    expect(types.filter((t) => t === 'order.ready_for_pickup')).toHaveLength(2);
  });

  async function firstOrder() {
    const page = await api().get('/orders').set(owner).expect(200);
    return page.body.orders.at(-1) as Order;
  }

  it('prices from the menu, snapshots lines and geocodes delivery addresses', async () => {
    const placed = await api()
      .post('/orders')
      .set(owner)
      .send({ branchId: SOHO, ...delivery() });
    expect(placed.status).toBe(201);
    const order = (await api().get(`/orders/${placed.body.id}`).set(owner)).body as Order;
    expect(order).toMatchObject({
      channel: 'phone',
      currency: 'GBP',
      subtotalMinor: 2600,
      totalMinor: 2600,
      prepTimeMinutes: 15,
      menuVersion: 7,
      deliveryAddress: {
        line1: '12 Greek Street',
        location: { lat: 51.5145, lng: -0.13 },
        instructions: 'Ring twice',
      },
    });
    expect(order.items[0]).toMatchObject({
      name: 'Margherita',
      unitPriceMinor: 1300,
      lineTotalMinor: 2600,
      options: [{ name: 'Large', priceDeltaMinor: 300 }],
    });

    const [created] = await outboxEvents(ctx.db);
    expect(created).toMatchObject({ type: 'order.created', tenantId: order.organizationId });
  });

  it('refuses orders it can’t fulfil', async () => {
    ctx.soldOut.add(SALAD);
    const soldOut = await api()
      .post(`/public/branches/${SOHO}/orders`)
      .set(anonymous)
      .send(pickup({ items: [{ itemId: SALAD, quantity: 1 }] }))
      .expect(422);
    expect(soldOut.body.error).toMatchObject({ code: 'ORDER_INVALID' });
    expect(soldOut.body.error.details.problems[0].code).toBe('ITEM_SOLD_OUT');

    const far = await api()
      .post(`/public/branches/${SOHO}/orders`)
      .set(anonymous)
      .send(
        delivery({
          deliveryAddress: {
            line1: 'Far away',
            city: 'Oxford',
            country: 'United Kingdom',
            location: { lat: 51.752, lng: -1.2577 },
          },
        }),
      )
      .expect(422);
    expect(far.body.error.code).toBe('OUT_OF_DELIVERY_AREA');

    ctx.unknownAddresses.add('Nowhere 1');
    const unknown = await api()
      .post(`/public/branches/${SOHO}/orders`)
      .set(anonymous)
      .send(delivery({ deliveryAddress: { line1: 'Nowhere 1', city: 'London', country: 'UK' } }))
      .expect(422);
    expect(unknown.body.error.code).toBe('ADDRESS_NOT_FOUND');

    // Public orders need an email; delivery needs an address.
    await api()
      .post(`/public/branches/${SOHO}/orders`)
      .set(anonymous)
      .send(pickup({ customer: { name: 'Ada' } }))
      .expect(400);
    await api()
      .post(`/public/branches/${SOHO}/orders`)
      .set(anonymous)
      .send(pickup({ fulfillment: 'delivery' }))
      .expect(400);
    expect(await ctx.db.order.count()).toBe(0);
  });

  it('de-duplicates retried submissions', async () => {
    const first = await api()
      .post(`/public/branches/${SOHO}/orders`)
      .set({ ...anonymous, 'idempotency-key': 'checkout-42' })
      .send(pickup())
      .expect(201);
    const retry = await api()
      .post(`/public/branches/${SOHO}/orders`)
      .set({ ...anonymous, 'idempotency-key': 'checkout-42' })
      .send(pickup())
      .expect(200);
    expect(retry.headers['idempotent-replayed']).toBe('true');
    expect(retry.body.id).toBe(first.body.id);

    const webhook = {
      order_id: 'P-9',
      store_id: SOHO,
      type: 'pickup',
      customer: { name: 'Grace' },
      lines: [{ item_id: SALAD, qty: 1 }],
    };
    const a = await api()
      .post('/partners/generic-webhook/orders')
      .set(asApiKey(['orders:write']))
      .send(webhook);
    const b = await api()
      .post('/partners/generic-webhook/orders')
      .set(asApiKey(['orders:write']))
      .send(webhook);
    expect([a.status, b.status]).toEqual([201, 200]);
    expect(b.body.id).toBe(a.body.id);
    expect(await ctx.db.order.count()).toBe(2);

    await api()
      .post('/partners/unknown/orders')
      .set(asApiKey(['orders:write']))
      .send(webhook)
      .expect(404);
    await api()
      .post('/partners/generic-webhook/orders')
      .set(asApiKey(['orders:write']))
      .send({})
      .expect(400);
  });

  it('enforces the lifecycle and resolves races', async () => {
    const placed = await api()
      .post('/orders')
      .set(owner)
      .send({ branchId: SOHO, ...pickup() });
    const id = placed.body.id as string;
    const move = (to: string, reason?: string) =>
      api().post(`/orders/${id}/transitions`).set(staff).send({ to, reason });

    await move('ready_for_pickup').expect(409);
    await move('accepted').expect(200);
    await move('accepted').expect(409);
    await move('rejected').expect(409);
    await move('ready_for_pickup').expect(200);
    await move('picked_up').expect(200);
    // Pickup orders end when collected.
    const done = await move('delivered').expect(409);
    expect(done.body.error.code).toBe('INVALID_TRANSITION');

    const other = await api()
      .post('/orders')
      .set(owner)
      .send({ branchId: SOHO, ...pickup() });
    const results = await Promise.all([
      api().post(`/orders/${other.body.id}/transitions`).set(staff).send({ to: 'accepted' }),
      api()
        .post(`/orders/${other.body.id}/transitions`)
        .set(owner)
        .send({ to: 'rejected', reason: 'Busy' }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('adjusts prep time and moves the ready time', async () => {
    ctx.clock.now = new Date('2026-12-21T12:00:00Z');
    const placed = await api()
      .post('/orders')
      .set(owner)
      .send({ branchId: SOHO, ...pickup() });
    const accepted = await api()
      .post(`/orders/${placed.body.id}/transitions`)
      .set(staff)
      .send({ to: 'accepted' })
      .expect(200);
    expect(accepted.body.readyAt).toBe('2026-12-21T12:15:00.000Z');

    const slower = await api()
      .patch(`/orders/${placed.body.id}/prep-time`)
      .set(staff)
      .send({ minutes: 25 })
      .expect(200);
    expect(slower.body).toMatchObject({ prepTimeMinutes: 25, readyAt: '2026-12-21T12:25:00.000Z' });
    const detail = await api().get(`/orders/${placed.body.id}`).set(staff);
    expect(detail.body.history.at(-1).note).toBe('Prep time 15 → 25 min');
    expect(await outboxTypes(ctx.db)).toContain('order.prep_time_changed');
  });

  it('auto-accepts, and rejects orders nobody accepted in time', async () => {
    await api()
      .put(`/branches/${CAMDEN}/order-settings`)
      .set(owner)
      .send({ autoAccept: true, acceptTimeoutMinutes: 3 })
      .expect(200);
    const auto = await api()
      .post('/orders')
      .set(owner)
      .send({ branchId: CAMDEN, ...pickup() });
    expect(auto.body.status).toBe('accepted');
    expect(auto.body.number).toBe(1);

    ctx.clock.now = new Date('2026-12-21T12:00:00Z');
    const waiting = await api()
      .post('/orders')
      .set(owner)
      .send({ branchId: SOHO, ...pickup() });
    expect(waiting.body.status).toBe('received');
    ctx.clock.now = new Date('2026-12-21T12:04:00Z');
    expect(await ctx.orders.expireUnaccepted()).toBe(0);
    ctx.clock.now = new Date('2026-12-21T12:05:00Z');
    expect(await ctx.orders.expireUnaccepted()).toBe(1);

    const detail = await api().get(`/orders/${waiting.body.id}`).set(owner);
    expect(detail.body.status).toBe('rejected');
    expect(detail.body.history.at(-1)).toMatchObject({
      note: 'Not accepted in time',
      actor: { kind: 'system' },
    });
    const rejected = (await outboxEvents(ctx.db)).find((e) => e.type === 'order.rejected');
    expect(rejected?.payload).toMatchObject({ automatic: true, reason: 'Not accepted in time' });
  });

  it('keeps orders inside their tenant and branch', async () => {
    const soho = await api()
      .post('/orders')
      .set(owner)
      .send({ branchId: SOHO, ...pickup() });
    const camden = await api()
      .post('/orders')
      .set(owner)
      .send({ branchId: CAMDEN, ...pickup() });

    // Staff see and work their own branch only.
    const list = await api().get('/orders').set(staff).expect(200);
    expect(list.body.orders.map((o: Order) => o.id)).toEqual([soho.body.id]);
    await api().get(`/orders/${camden.body.id}`).set(staff).expect(403);
    await api()
      .post('/orders')
      .set(staff)
      .send({ branchId: CAMDEN, ...pickup() })
      .expect(403);
    await api()
      .put(`/branches/${SOHO}/order-settings`)
      .set(staff)
      .send({ autoAccept: true, acceptTimeoutMinutes: 5 })
      .expect(403);

    // Other organizations see nothing.
    const stranger = asMember('org_owner', null, '10000000-0000-4000-8000-000000000002');
    await api().get(`/orders/${soho.body.id}`).set(stranger).expect(404);
    await api()
      .post('/orders')
      .set(stranger)
      .send({ branchId: SOHO, ...pickup() })
      .expect(404);
    await api()
      .post('/orders')
      .set(owner)
      .send({ branchId: ELSEWHERE, ...pickup() })
      .expect(404);

    // API keys need the right scope.
    await api()
      .get('/orders')
      .set(asApiKey(['orders:write']))
      .expect(403);
    await api()
      .get('/orders')
      .set(asApiKey(['orders:read']))
      .expect(200);
    await api()
      .post('/orders')
      .set(asApiKey(['orders:read']))
      .send({ branchId: SOHO, ...pickup() })
      .expect(403);
  });

  it('lists with filters, search and cursor pages', async () => {
    for (let i = 0; i < 5; i += 1) {
      ctx.clock.now = new Date(Date.UTC(2026, 11, 21, 12, i));
      await api()
        .post('/orders')
        .set(owner)
        .send({ branchId: SOHO, ...pickup({ customer: { name: i === 3 ? 'Zelda' : 'Ada' } }) });
    }
    const all = await api().get('/orders?limit=2').set(owner).expect(200);
    expect(all.body.orders.map((o: Order) => o.number)).toEqual([5, 4]);
    const next = await api().get(`/orders?limit=2&cursor=${all.body.nextCursor}`).set(owner);
    expect(next.body.orders.map((o: Order) => o.number)).toEqual([3, 2]);
    const last = await api().get(`/orders?limit=2&cursor=${next.body.nextCursor}`).set(owner);
    expect(last.body).toMatchObject({ nextCursor: null });

    expect((await api().get('/orders?q=zel').set(owner)).body.orders).toHaveLength(1);
    expect((await api().get('/orders?q=%232').set(owner)).body.orders[0].number).toBe(2);
    expect((await api().get('/orders?status=active').set(owner)).body.orders).toHaveLength(5);
    expect((await api().get('/orders?status=delivered').set(owner)).body.orders).toHaveLength(0);
    const window = await api()
      .get('/orders?from=2026-12-21T12:01:00Z&to=2026-12-21T12:03:00Z')
      .set(owner);
    expect(window.body.orders.map((o: Order) => o.number)).toEqual([3, 2]);
  });

  it('links storefront orders to signed-in customers and shows them their own', async () => {
    const cara = asCustomer('00000000-0000-4000-8000-0000000000c1', 'Cara');
    const dan = asCustomer('00000000-0000-4000-8000-0000000000d1', 'Dan');
    const mine = await api()
      .post(`/public/branches/${SOHO}/orders`)
      .set(cara)
      .send(pickup({ channel: 'web' }))
      .expect(201);
    await api()
      .post(`/public/branches/${SOHO}/orders`)
      .set(anonymous)
      .send(pickup({ channel: 'web' }))
      .expect(201);

    const detail = (await api().get(`/orders/${mine.body.id}`).set(owner)).body;
    expect(detail.history[0].actor).toEqual({
      kind: 'customer',
      id: '00000000-0000-4000-8000-0000000000c1',
      name: 'Ada',
    });

    await api()
      .post(`/orders/${mine.body.id}/transitions`)
      .set(owner)
      .send({ to: 'rejected', reason: 'Out of dough' })
      .expect(200);

    const list = await api().get('/customer/orders').set(cara).expect(200);
    expect(list.body.nextCursor).toBeNull();
    expect(list.body.orders).toHaveLength(1);
    expect(list.body.orders[0]).toMatchObject({
      id: mine.body.id,
      number: 1,
      restaurantName: 'Pasta Place',
      branchName: 'Soho',
      status: 'rejected',
      totalMinor: 2600,
      timeline: [
        { status: 'received', reason: null },
        { status: 'rejected', reason: 'Out of dough' },
      ],
    });
    await api().get(`/customer/orders/${mine.body.id}`).set(cara).expect(200);

    // Nobody else's.
    expect((await api().get('/customer/orders').set(dan)).body.orders).toEqual([]);
    await api().get(`/customer/orders/${mine.body.id}`).set(dan).expect(404);
    await api().get('/customer/orders').set(owner).expect(403);
    await api().get('/customer/orders').set(anonymous).expect(401);
  });
});
