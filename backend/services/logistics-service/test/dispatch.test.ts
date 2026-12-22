import {
  DEFAULT_DISPATCH_SETTINGS,
  HEADERS,
  type EventEnvelope,
  type GeoPoint,
  type orderAccepted,
} from '@dishpatch/contracts';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, inject, it } from 'vitest';
import type { z } from 'zod';
import { addToOutbox } from '../src/infra/events.js';
import { scoreCandidate } from '../src/modules/dispatch/scoring.js';
import { asOps, asUser, outboxTypes, resetDatabase, setup, token } from './helpers.js';

const databaseUrl = inject('databaseUrl');

describe('candidate scoring', () => {
  const weights = DEFAULT_DISPATCH_SETTINGS.weights;
  const readyAt = new Date('2027-01-11T12:15:00Z');
  const at = (minutes: number) => new Date(readyAt.getTime() + minutes * 60_000);

  it('prefers the closer courier, all else equal', () => {
    const near = scoreCandidate(
      { etaSeconds: 300, arrival: at(-10), readyAt, recentDeliveries: 0, rating: null },
      weights,
    );
    const far = scoreCandidate(
      { etaSeconds: 1200, arrival: at(5), readyAt, recentDeliveries: 0, rating: null },
      weights,
    );
    expect(near).toBeGreaterThan(far);
  });

  it('spreads work and rewards ratings when distances match', () => {
    const base = { etaSeconds: 600, arrival: at(0), readyAt, rating: null };
    expect(scoreCandidate({ ...base, recentDeliveries: 0 }, weights)).toBeGreaterThan(
      scoreCandidate({ ...base, recentDeliveries: 5 }, weights),
    );
    expect(scoreCandidate({ ...base, recentDeliveries: 0, rating: 4.9 }, weights)).toBeGreaterThan(
      scoreCandidate({ ...base, recentDeliveries: 0, rating: 3.1 }, weights),
    );
    // A courier without a location still scores, just low.
    expect(
      scoreCandidate(
        { etaSeconds: null, arrival: null, readyAt, recentDeliveries: 0, rating: null },
        weights,
      ),
    ).toBeGreaterThan(0);
  });
});

describe.skipIf(!databaseUrl)('dispatch (database)', () => {
  const ctx = setup(databaseUrl ?? undefined);
  const api = () => request(ctx.app);
  const ops = asOps();
  const BRANCH = '20000000-0000-4000-8000-000000000001';
  const ORG = '10000000-0000-4000-8000-000000000001';
  // Soho, London.
  const RESTAURANT: GeoPoint = { lat: 51.5136, lng: -0.1365 };
  // Monday 11 January 2027, 12:00 in London.
  const NOON = new Date('2027-01-11T12:00:00Z');
  const minutes = (n: number) => new Date(NOON.getTime() + n * 60_000);

  let zoneId: string;
  let shiftId: string;

  beforeEach(async () => {
    await resetDatabase(ctx.db);
    ctx.clock.now = NOON;
    ctx.routing.seconds = null;
    ctx.branches.set(BRANCH, {
      id: BRANCH,
      organizationId: ORG,
      organizationName: 'Pasta Place',
      name: 'Soho',
      timezone: 'Europe/London',
      active: true,
      location: RESTAURANT,
      deliveryRadiusKm: 3,
      address: {
        line1: '1 Greek St',
        line2: null,
        city: 'London',
        postalCode: 'W1D 4DH',
        country: 'UK',
      },
      phone: '+44 20 0000 0000',
    });
    const zone = await api()
      .post('/ops/zones')
      .set(ops)
      .send({
        name: 'Soho',
        city: 'London',
        center: RESTAURANT,
        radiusKm: 5,
        timezone: 'Europe/London',
        surchargeMinor: 150,
      })
      .expect(201);
    zoneId = zone.body.id;
    const shift = await ctx.db.shift.create({
      data: {
        zoneId,
        startsAt: minutes(-120),
        endsAt: minutes(240),
        capacity: 10,
        status: 'published',
      },
    });
    shiftId = shift.id;
  });
  afterAll(() => ctx.db.$disconnect());

  let next = 1;
  /** An active courier, clocked in and available, optionally located. */
  async function courier(name: string, location: GeoPoint | null, vehicle = 'bicycle' as const) {
    const n = next++;
    const userId = `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
    const c = await ctx.db.courier.create({
      data: {
        userId,
        name,
        email: `${name.toLowerCase()}@example.com`,
        phone: `+44 7700 90000${n}`,
        status: 'active',
        zoneId,
        vehicle,
        availability: 'available',
        activatedAt: minutes(-1000),
      },
    });
    await ctx.db.shiftAssignment.create({
      data: {
        shiftId,
        courierId: c.id,
        status: 'clocked_in',
        source: 'assigned',
        clockedInAt: minutes(-60),
      },
    });
    if (location) await ctx.locations.set(c.id, location, NOON);
    return { id: c.id, as: asUser(userId, name, 'courier') };
  }

  /** What order-service publishes when a delivery order is accepted. */
  async function acceptOrder(orderNumber = 1, readyInMinutes = 15) {
    const orderId = `50000000-0000-4000-8000-${String(orderNumber).padStart(12, '0')}`;
    const payload: z.output<typeof orderAccepted.payload> = {
      orderId,
      organizationId: ORG,
      branchId: BRANCH,
      number: orderNumber,
      fulfillment: 'delivery',
      prepTimeMinutes: readyInMinutes,
      readyAt: minutes(readyInMinutes).toISOString(),
      delivery: {
        restaurantName: 'Pasta Place',
        branchName: 'Soho',
        customer: { name: 'Cara Customer', phone: '+44 7700 900999' },
        dropoff: {
          line1: '20 Camden High St',
          city: 'London',
          postalCode: 'NW1 0JH',
          country: 'UK',
          location: { lat: 51.535, lng: -0.1405 },
          instructions: 'Ring twice',
        },
        itemCount: 3,
        notes: null,
      },
    };
    const branch = await ctx.dispatch.branchFor(payload);
    await ctx.db.$transaction(async (tx) => {
      const events = await ctx.dispatch.createFromOrder(tx, payload, branch);
      await addToOutbox(tx, events);
    });
    const d = await ctx.db.delivery.findUniqueOrThrow({ where: { orderId } });
    return { orderId, deliveryId: d.id };
  }

  const work = (as: Record<string, string>) => api().get('/courier/work').set(as).expect(200);

  async function events(type: string): Promise<EventEnvelope[]> {
    const rows = await ctx.db.outboxEvent.findMany({
      where: { eventType: type },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => r.envelope as unknown as EventEnvelope);
  }

  it('offers an accepted order to the nearest courier, who delivers it end to end', async () => {
    const ada = await courier('Ada', { lat: 51.5145, lng: -0.137 }); // ~0.1 km away
    const ben = await courier('Ben', { lat: 51.53, lng: -0.12 }); // ~2.2 km away
    const { orderId, deliveryId } = await acceptOrder();

    // Ready at 12:15; offers start 12 minutes before.
    expect((await ctx.dispatch.tick()).offered).toBe(0);
    ctx.clock.now = minutes(4);
    expect((await ctx.dispatch.tick()).offered).toBe(1);

    const offered = await work(ada.as);
    expect(offered.body.offer).toMatchObject({
      deliveryId,
      restaurantName: 'Pasta Place',
      dropoffArea: 'London, NW1',
      itemCount: 3,
    });
    // The offer doesn't show who or exactly where.
    expect(JSON.stringify(offered.body.offer)).not.toContain('Camden High');
    expect((await work(ben.as)).body.offer).toBeNull();

    // Only Ada can take it.
    const offerId = offered.body.offer.id as string;
    await api().post(`/courier/offers/${offerId}/accept`).set(ben.as).expect(404);
    const accepted = await api().post(`/courier/offers/${offerId}/accept`).set(ada.as).expect(200);
    expect(accepted.body).toMatchObject({
      availability: 'on_delivery',
      offer: null,
      job: {
        id: deliveryId,
        status: 'assigned',
        dropoff: { name: 'Cara Customer', instructions: 'Ring twice' },
        proofRequired: true,
      },
    });
    const [assigned] = await events('delivery.assigned');
    expect(assigned!.payload).toMatchObject({
      courierName: 'Ada',
      vehicle: 'bicycle',
      manual: false,
    });

    // Steps in order; no skipping ahead.
    const step = (path: string) =>
      api().post(`/courier/deliveries/${deliveryId}/${path}`).set(ada.as);
    await step('arrived-dropoff').expect(409);
    await step('arrived-pickup').expect(200);
    ctx.clock.now = minutes(16);
    ctx.routing.seconds = 600;
    const picked = await step('picked-up').expect(200);
    expect(picked.body.job.status).toBe('picked_up');
    // The road said 10 minutes by car; a bicycle is slower.
    expect(new Date(picked.body.job.dropoffEtaAt).getTime()).toBe(minutes(16).getTime() + 960_000);
    ctx.clock.now = minutes(34);
    await step('arrived-dropoff').expect(200);

    // Proof: a photo uploaded to this delivery's private folder.
    await step('complete').send({}).expect(400);
    const signature = await step('proof/signature').expect(200);
    expect(signature.body).toMatchObject({
      folder: `dishpatch/deliveries/${deliveryId}`,
      type: 'authenticated',
    });
    await step('complete')
      .send({
        proof: { publicId: 'dishpatch/deliveries/other/x', format: 'jpg', resourceType: 'image' },
      })
      .expect(400);
    const done = await step('complete')
      .send({
        proof: { publicId: `${signature.body.folder}/door`, format: 'jpg', resourceType: 'image' },
      })
      .expect(200);
    expect(done.body).toMatchObject({ availability: 'available', job: null });

    const types = await outboxTypes(ctx.db);
    for (const type of [
      'delivery.created',
      'delivery.offered',
      'delivery.assigned',
      'delivery.picked_up',
      'delivery.completed',
    ]) {
      expect(types).toContain(type);
    }
    const [completed] = await events('delivery.completed');
    expect(completed!.payload).toMatchObject({
      courierName: 'Ada',
      hasProof: true,
      durationSeconds: 18 * 60,
      zoneName: 'Soho',
      zoneSurchargeMinor: 150,
    });
    expect(
      (await events('delivery.status_changed')).map((e) => (e.payload as { to: string }).to),
    ).toEqual([
      'pending_assignment',
      'assigned',
      'courier_at_pickup',
      'picked_up',
      'courier_at_dropoff',
      'delivered',
    ]);
    // 18 minutes against a 16-minute estimate: the zone's noon factor moves up a little.
    const factor = await ctx.db.etaFactor.findFirstOrThrow({ where: { zoneId } });
    expect(factor).toMatchObject({ hour: 12, samples: 1 });
    expect(factor.factor).toBeGreaterThan(1);

    // Ops see it finished, with the photo.
    const board = await api().get('/ops/dispatch').set(ops).expect(200);
    expect(board.body.recent).toEqual([
      expect.objectContaining({ id: deliveryId, status: 'delivered', hasProof: true }),
    ]);
    const proof = await api().get(`/ops/deliveries/${deliveryId}/proof`).set(ops).expect(200);
    expect(proof.body.url).toContain('type=authenticated');
    await api().get('/ops/dispatch').set(ada.as).expect(403);

    // The customer's rating counts towards the courier's average; an older one arriving late not.
    const rate = (stars: number, at: number) =>
      ctx.db.$transaction((tx) => ctx.dispatch.onCourierRated(tx, orderId, stars, minutes(at)));
    await rate(4, 60);
    await rate(5, 70);
    await rate(1, 65);
    expect(await ctx.db.courier.findUniqueOrThrow({ where: { id: ada.id } })).toMatchObject({
      ratingAverage: 5,
      ratingCount: 1,
    });
    const page = await api()
      .get('/internal/analytics/deliveries')
      .set(HEADERS.internalToken, token)
      .expect(200);
    expect(page.body).toMatchObject({
      next: null,
      rows: [{ orderId, delivered: true, courierId: ada.id, zone: { id: zoneId } }],
    });
    const shifts = await api()
      .get('/internal/analytics/shifts')
      .set(HEADERS.internalToken, token)
      .expect(200);
    expect(shifts.body.rows).toContainEqual(
      expect.objectContaining({ courierId: ada.id, startedAt: minutes(-60).toISOString() }),
    );
  });

  it('moves on when an offer is declined or expires, and flags a delivery nobody takes', async () => {
    const ada = await courier('Ada', { lat: 51.5145, lng: -0.137 });
    const ben = await courier('Ben', { lat: 51.52, lng: -0.13 });
    const { deliveryId, orderId } = await acceptOrder(1, 5);
    await ctx.dispatch.tick();

    const first = (await work(ada.as)).body.offer;
    await api().post(`/courier/offers/${first.id}/decline`).set(ada.as).expect(200);
    await ctx.dispatch.tick();
    const second = (await work(ben.as)).body.offer;
    expect(second.deliveryId).toBe(deliveryId);

    // Ben lets it run out; Ada turned it down, so nobody is left.
    ctx.clock.now = minutes(2);
    await ctx.dispatch.tick();
    await api().post(`/courier/offers/${second.id}/accept`).set(ben.as).expect(409);
    expect((await work(ada.as)).body.offer).toBeNull();

    // 10 minutes after the food is ready: flagged for ops and the restaurant.
    ctx.clock.now = minutes(16);
    expect((await ctx.dispatch.tick()).unassignable).toBe(1);
    const [flag] = await events('delivery.unassignable');
    expect(flag!.payload).toMatchObject({ deliveryId, orderId, attempts: 2 });
    const detail = await api().get(`/ops/deliveries/${deliveryId}`).set(ops).expect(200);
    expect(detail.body.unassignableSince).toBe(minutes(16).toISOString());
    expect(detail.body.offers.map((o: { status: string }) => o.status)).toEqual([
      'declined',
      'expired',
    ]);

    // Ops see why each courier was skipped, and assign Ada anyway.
    const candidates = await api()
      .get(`/ops/deliveries/${deliveryId}/candidates`)
      .set(ops)
      .expect(200);
    expect(candidates.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'Ada', blocker: 'Turned this job down' }),
      ]),
    );
    const assigned = await api()
      .post(`/ops/deliveries/${deliveryId}/assign`)
      .set(ops)
      .send({ courierId: ada.id })
      .expect(200);
    expect(assigned.body).toMatchObject({ status: 'assigned', courier: { name: 'Ada' } });
    expect((await work(ada.as)).body.job.id).toBe(deliveryId);

    // Reassigned to Ben: Ada is free again.
    await api()
      .post(`/ops/deliveries/${deliveryId}/assign`)
      .set(ops)
      .send({ courierId: ben.id })
      .expect(200);
    expect((await work(ada.as)).body).toMatchObject({ availability: 'available', job: null });
    expect((await work(ben.as)).body.availability).toBe('on_delivery');

    // Ben hands it back before pickup; it's back in the pool, not offered to him again.
    await api().post(`/courier/deliveries/${deliveryId}/release`).set(ben.as).send({}).expect(200);
    expect((await work(ben.as)).body.availability).toBe('available');
    ctx.clock.now = minutes(17);
    await ctx.dispatch.tick();
    expect((await work(ben.as)).body.offer).toBeNull();
  });

  it('stops when the order is cancelled or the restaurant delivers it, and on suspension', async () => {
    const ada = await courier('Ada', { lat: 51.5145, lng: -0.137 });
    const one = await acceptOrder(1, 5);
    await ctx.dispatch.tick();
    const offer = (await work(ada.as)).body.offer;
    await api().post(`/courier/offers/${offer.id}/accept`).set(ada.as).expect(200);

    // The order is cancelled: the courier is freed.
    await ctx.db.$transaction(async (tx) =>
      addToOutbox(
        tx,
        await ctx.dispatch.cancelForOrder(tx, one.orderId, 'Customer changed their mind'),
      ),
    );
    expect((await work(ada.as)).body).toMatchObject({ availability: 'available', job: null });
    expect(
      (await ctx.db.delivery.findUniqueOrThrow({ where: { id: one.deliveryId } })).status,
    ).toBe('cancelled');

    // Picked up by the restaurant's own driver before anyone was assigned.
    const two = await acceptOrder(2, 60);
    await ctx.db.$transaction((tx) =>
      ctx.dispatch.cancelForOrder(tx, two.orderId, 'The restaurant handled this delivery', {
        onlyUnassigned: true,
      }),
    );
    expect(
      (await ctx.db.delivery.findUniqueOrThrow({ where: { id: two.deliveryId } })).status,
    ).toBe('cancelled');

    // Suspending a courier hands their job back, unless the food is already with them.
    const three = await acceptOrder(3, 5);
    await ctx.dispatch.tick();
    const third = (await work(ada.as)).body.offer;
    await api().post(`/courier/offers/${third.id}/accept`).set(ada.as).expect(200);
    await api().post(`/courier/deliveries/${three.deliveryId}/picked-up`).set(ada.as).expect(200);
    const blocked = await api()
      .post(`/ops/couriers/${ada.id}/transitions`)
      .set(ops)
      .send({ to: 'suspended', note: 'Investigating a complaint' })
      .expect(409);
    expect(blocked.body.error.code).toBe('COURIER_ON_DELIVERY');

    const four = await acceptOrder(4, 5);
    const ben = await courier('Ben', { lat: 51.52, lng: -0.13 });
    await api()
      .post(`/ops/deliveries/${four.deliveryId}/assign`)
      .set(ops)
      .send({ courierId: ben.id })
      .expect(200);
    await api()
      .post(`/ops/couriers/${ben.id}/transitions`)
      .set(ops)
      .send({ to: 'suspended', note: 'Investigating a complaint' })
      .expect(200);
    const back = await ctx.db.delivery.findUniqueOrThrow({ where: { id: four.deliveryId } });
    expect(back).toMatchObject({ status: 'pending_assignment', courierId: null });
  });

  it('lets couriers share their location only while on shift', async () => {
    const ada = await courier('Ada', null);
    expect((await work(ada.as)).body.located).toBe(false);
    await api().put('/courier/location').set(ada.as).send({ lat: 51.51, lng: -0.13 }).expect(204);
    expect((await work(ada.as)).body.located).toBe(true);
    await ctx.db.courier.update({ where: { id: ada.id }, data: { availability: 'offline' } });
    await api().put('/courier/location').set(ada.as).send({ lat: 51.51, lng: -0.13 }).expect(409);
    await api().put('/courier/location').set(ada.as).send({ lat: 95, lng: 0 }).expect(400);
  });

  describe('tracking links', () => {
    const tokenOf = async (deliveryId: string) =>
      (await ctx.db.delivery.findUniqueOrThrow({ where: { id: deliveryId } })).trackingToken!;
    // What the gateway sends for someone who isn't signed in.
    const PUBLIC = { 'x-internal-token': token };
    const follow = (link: string) => api().get(`/public/tracking/${link}`).set(PUBLIC);
    const share = (as: Record<string, string>, at: GeoPoint) =>
      api().put('/courier/location').set(as).send(at).expect(204);

    async function assigned() {
      const ada = await courier('Ada Lovelace', { lat: 51.52, lng: -0.13 });
      const { deliveryId } = await acceptOrder(1, 15);
      ctx.clock.now = minutes(4);
      await ctx.dispatch.tick();
      const { offer } = (await work(ada.as)).body;
      await api().post(`/courier/offers/${offer.id}/accept`).set(ada.as).expect(200);
      return { ada, deliveryId, link: await tokenOf(deliveryId) };
    }

    it('show the delivery and its courier, and nothing private', async () => {
      const { deliveryId: waiting } = await acceptOrder(9, 60);
      const before = (await follow(await tokenOf(waiting)).expect(200)).body;
      expect(before).toMatchObject({ status: 'pending_assignment', courier: null, position: null });
      const [created] = await events('delivery.created');
      expect(created!.payload).toMatchObject({ trackingToken: await tokenOf(waiting) });

      const { ada, deliveryId, link } = await assigned();
      expect(link.length).toBeGreaterThanOrEqual(32);
      await share(ada.as, { lat: 51.517, lng: -0.134 });
      const res = await follow(link).expect(200);
      expect(res.body).toMatchObject({
        orderNumber: 1,
        restaurant: { name: 'Pasta Place', phone: '+44 20 0000 0000' },
        status: 'assigned',
        courier: { name: 'Ada', vehicle: 'bicycle' },
        position: { lat: 51.517, lng: -0.134 },
      });
      for (const secret of ['Lovelace', '7700', 'Camden', 'Cara', 'Ring twice', deliveryId]) {
        expect(JSON.stringify(res.body)).not.toContain(secret);
      }

      // Unassigned: neither the courier nor their steps show any more.
      await api().post(`/ops/deliveries/${deliveryId}/unassign`).set(ops).expect(200);
      const back = (await follow(link).expect(200)).body;
      expect(back).toMatchObject({ courier: null, position: null });
      expect(back.timeline).toHaveLength(1);

      await follow('nope').expect(404);
      ctx.clock.now = minutes(15 + 24 * 60 + 1);
      expect((await follow(link).expect(410)).body.error.code).toBe('TRACKING_EXPIRED');
    });

    it('stop showing where the courier is once the order is delivered', async () => {
      const { ada, deliveryId, link } = await assigned();
      const step = (path: string, body = {}) =>
        api().post(`/courier/deliveries/${deliveryId}/${path}`).set(ada.as).send(body).expect(200);
      await step('picked-up');
      await share(ada.as, { lat: 51.53, lng: -0.139 });
      expect((await follow(link)).body.position).not.toBeNull();
      await step('complete', {
        proof: {
          publicId: `dishpatch/deliveries/${deliveryId}/door`,
          format: 'jpg',
          resourceType: 'image',
        },
      });
      await share(ada.as, { lat: 51.6, lng: -0.2 });
      const done = (await follow(link).expect(200)).body;
      expect(done).toMatchObject({ status: 'delivered', position: null });
      await ctx.tracking.flush();
      const trail = await api().get(`/ops/deliveries/${deliveryId}/trail`).set(ops).expect(200);
      expect(trail.body.points).toMatchObject([{ lat: 51.53, lng: -0.139 }]);
      await api().get(`/ops/deliveries/${deliveryId}/trail`).set(ada.as).expect(403);
    });

    it('recalculate the ETA from where the courier is', async () => {
      const { ada, deliveryId } = await assigned();
      ctx.routing.seconds = 600; // 16 minutes by bicycle
      ctx.clock.now = minutes(20);
      await share(ada.as, { lat: 51.517, lng: -0.134 });
      await ctx.tracking.settle();
      const d = await ctx.db.delivery.findUniqueOrThrow({ where: { id: deliveryId } });
      expect(d.pickupEtaAt).toEqual(minutes(36));
      expect(d.dropoffEtaAt).toEqual(minutes(52));
      expect(await events('eta.updated')).toHaveLength(1);

      // Too soon, then too small a change: nothing new.
      ctx.routing.seconds = 60;
      ctx.clock.now = new Date(minutes(20).getTime() + 10_000);
      await share(ada.as, { lat: 51.516, lng: -0.134 });
      ctx.routing.seconds = 600;
      ctx.clock.now = new Date(minutes(20).getTime() + 40_000);
      await share(ada.as, { lat: 51.516, lng: -0.134 });
      await ctx.tracking.settle();
      expect(await events('eta.updated')).toHaveLength(1);
    });

    it('stream positions and changes as they happen', async () => {
      const { ada, deliveryId, link } = await assigned();
      const server = ctx.app.listen(0);
      const stop = new AbortController();
      try {
        const { port } = server.address() as AddressInfo;
        const url = `http://127.0.0.1:${port}/public/tracking`;
        expect((await fetch(`${url}/nope/stream`, { headers: PUBLIC })).status).toBe(404);
        const res = await fetch(`${url}/${link}/stream`, { headers: PUBLIC, signal: stop.signal });
        const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
        let text = '';
        const until = async (part: string) => {
          while (!text.includes(part)) {
            const { value, done } = await reader.read();
            if (done) throw new Error(`stream ended before ${part}`);
            text += value;
          }
        };
        await until('"status":"assigned"');
        await share(ada.as, { lat: 51.5151, lng: -0.1333 });
        await until('event: position\ndata: {"lat":51.5151,"lng":-0.1333');
        await api().post(`/courier/deliveries/${deliveryId}/picked-up`).set(ada.as).expect(200);
        await until('"status":"picked_up"');
      } finally {
        stop.abort();
        server.close();
      }
    });
  });

  it('keeps dispatch settings that ops can tune', async () => {
    const res = await api().get('/ops/dispatch/settings').set(ops).expect(200);
    expect(res.body).toEqual(DEFAULT_DISPATCH_SETTINGS);
    const changed = {
      ...DEFAULT_DISPATCH_SETTINGS,
      offerTimeoutSeconds: 30,
      weights: { ...DEFAULT_DISPATCH_SETTINGS.weights, rating: 0 },
    };
    await api().put('/ops/dispatch/settings').set(ops).send(changed).expect(200);
    expect((await api().get('/ops/dispatch/settings').set(ops).expect(200)).body).toEqual(changed);
    await api()
      .put('/ops/dispatch/settings')
      .set(ops)
      .send({ ...changed, offerTimeoutSeconds: 2 })
      .expect(400);
  });
});
