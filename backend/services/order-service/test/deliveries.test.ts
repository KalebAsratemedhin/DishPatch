import { createLogger } from '@dishpatch/common';
import {
  createEvent,
  deliveryAssigned,
  deliveryCompleted,
  deliveryCreated,
  deliveryPickedUp,
  deliveryStatusChanged,
  deliveryUnassignable,
  etaUpdated,
  type EventEnvelope,
} from '@dishpatch/contracts';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { handleDeliveryEvent } from '../src/consumers/deliveries.js';
import {
  asMember,
  LARGE,
  ORG,
  outboxEvents,
  PIZZA,
  resetDatabase,
  setup,
  SOHO,
} from './helpers.js';

const databaseUrl = inject('databaseUrl');

describe.skipIf(!databaseUrl)('delivery orders follow dispatch (database)', () => {
  const ctx = setup(databaseUrl ?? undefined);
  const api = () => request(ctx.app);
  const owner = asMember('org_owner');
  const staff = asMember('branch_staff', SOHO);
  const logger = createLogger({ service: 'test', level: 'silent' });
  const DELIVERY = '60000000-0000-4000-8000-000000000001';

  beforeEach(() => resetDatabase(ctx.db));
  afterAll(() => ctx.db.$disconnect());

  async function acceptedDeliveryOrder() {
    const placed = await api()
      .post('/orders')
      .set(owner)
      .send({
        branchId: SOHO,
        fulfillment: 'delivery',
        customer: { name: 'Ada', phone: '+44 20 0000 0000', email: 'ada@example.com' },
        items: [{ itemId: PIZZA, quantity: 2, optionIds: [LARGE] }],
        deliveryAddress: {
          line1: '12 Greek Street',
          city: 'London',
          country: 'United Kingdom',
          instructions: 'Ring twice',
        },
      })
      .expect(201);
    const id = placed.body.id as string;
    await api().post(`/orders/${id}/transitions`).set(staff).send({ to: 'accepted' }).expect(200);
    return id;
  }

  const ref = (orderId: string) => ({
    deliveryId: DELIVERY,
    orderId,
    organizationId: ORG,
    branchId: SOHO,
  });
  const meta = { producer: 'logistics-service' };
  const deliver = (event: EventEnvelope) => handleDeliveryEvent(ctx.db, ctx.orders, logger, event);
  const order = async (id: string) =>
    (await api().get(`/orders/${id}`).set(owner).expect(200)).body;

  it('tells dispatch where to deliver, then moves through pickup and delivery on its events', async () => {
    const id = await acceptedDeliveryOrder();

    // order.accepted carries the drop-off and customer for dispatch.
    const accepted = (await outboxEvents(ctx.db)).find((e) => e.type === 'order.accepted')!;
    expect(accepted.payload).toMatchObject({
      fulfillment: 'delivery',
      delivery: {
        restaurantName: 'Pasta Place',
        branchName: 'Soho',
        customer: { name: 'Ada', phone: '+44 20 0000 0000' },
        dropoff: { line1: '12 Greek Street', instructions: 'Ring twice' },
        itemCount: 2,
      },
    });

    const created = createEvent(
      deliveryCreated,
      { ...ref(id), zoneId: null, readyAt: new Date().toISOString(), trackingToken: 'link-1' },
      meta,
    );
    await deliver(created);
    await deliver(created); // redelivered: no effect
    expect((await order(id)).delivery).toMatchObject({
      status: 'pending_assignment',
      courier: null,
      trackingToken: 'link-1',
    });

    // The live ETA, recalculated on the way.
    const eta = new Date(Date.now() + 25 * 60_000).toISOString();
    await deliver(
      createEvent(etaUpdated, { ...ref(id), pickupEtaAt: null, dropoffEtaAt: eta }, meta),
    );
    expect((await order(id)).delivery.dropoffEtaAt).toBe(eta);

    // Nobody in time: the restaurant sees it.
    await deliver(
      createEvent(
        deliveryUnassignable,
        { ...ref(id), readyAt: new Date().toISOString(), attempts: 3 },
        meta,
      ),
    );
    expect((await order(id)).delivery.unassignable).toBe(true);

    const pickupEta = new Date(Date.now() + 8 * 60_000).toISOString();
    await deliver(
      createEvent(
        deliveryAssigned,
        {
          ...ref(id),
          courierId: '70000000-0000-4000-8000-000000000001',
          courierName: 'Ben Biker',
          courierPhone: '+44 7700 900001',
          vehicle: 'e_bike',
          pickupEtaAt: pickupEta,
          dropoffEtaAt: null,
          manual: false,
        },
        meta,
      ),
    );
    await deliver(
      createEvent(
        deliveryStatusChanged,
        {
          ...ref(id),
          from: 'pending_assignment',
          to: 'assigned',
          courierId: null,
          at: new Date().toISOString(),
        },
        meta,
      ),
    );
    expect((await order(id)).delivery).toEqual({
      status: 'assigned',
      courier: { name: 'Ben Biker', phone: '+44 7700 900001', vehicle: 'e_bike' },
      pickupEtaAt: pickupEta,
      dropoffEtaAt: null,
      unassignable: false,
      trackingToken: 'link-1',
    });

    // The courier has it: staff can't mark it picked up or delivered by hand.
    const manual = await api()
      .post(`/orders/${id}/transitions`)
      .set(staff)
      .send({ to: 'ready_for_pickup' })
      .expect(200);
    expect(manual.body.status).toBe('ready_for_pickup');
    const blocked = await api()
      .post(`/orders/${id}/transitions`)
      .set(staff)
      .send({ to: 'picked_up' })
      .expect(409);
    expect(blocked.body.error.code).toBe('COURIER_ON_IT');

    // Courier events alone finish the order.
    const at = new Date().toISOString();
    await deliver(
      createEvent(
        deliveryPickedUp,
        { ...ref(id), courierId: 'c', courierName: 'Ben Biker', at, dropoffEtaAt: at },
        meta,
      ),
    );
    expect((await order(id)).status).toBe('picked_up');
    await deliver(
      createEvent(
        deliveryCompleted,
        {
          ...ref(id),
          courierId: 'c',
          courierName: 'Ben Biker',
          at,
          hasProof: true,
          durationSeconds: 900,
          distanceKm: 1.2,
        },
        meta,
      ),
    );
    const done = await order(id);
    expect(done.status).toBe('delivered');
    expect(done.history.slice(-2)).toEqual([
      expect.objectContaining({
        to: 'picked_up',
        actor: expect.objectContaining({ name: 'Ben Biker (courier)' }),
      }),
      expect.objectContaining({ to: 'delivered' }),
    ]);
  });

  it('skips the kitchen’s missing "ready" tap when the courier collects early', async () => {
    const id = await acceptedDeliveryOrder();
    const at = new Date().toISOString();
    await deliver(
      createEvent(
        deliveryPickedUp,
        { ...ref(id), courierId: 'c', courierName: 'Ben', at, dropoffEtaAt: null },
        meta,
      ),
    );
    const o = await order(id);
    expect(o.status).toBe('picked_up');
    expect(o.history.map((h: { to: string }) => h.to)).toEqual([
      'received',
      'accepted',
      'ready_for_pickup',
      'picked_up',
    ]);
  });
});
