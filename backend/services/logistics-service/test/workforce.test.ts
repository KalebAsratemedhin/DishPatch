import request from 'supertest';
import { afterAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { shiftWindow, zonedToUtc } from '../src/modules/workforce/time.js';
import { asOps, asUser, outboxTypes, resetDatabase, setup } from './helpers.js';

const databaseUrl = inject('databaseUrl');

describe('zone time', () => {
  it('turns wall-clock times into instants, across DST and midnight', () => {
    expect(zonedToUtc('2027-01-11', '10:00', 'Europe/London').toISOString()).toBe(
      '2027-01-11T10:00:00.000Z',
    );
    expect(zonedToUtc('2027-07-12', '10:00', 'Europe/London').toISOString()).toBe(
      '2027-07-12T09:00:00.000Z',
    );
    expect(zonedToUtc('2027-01-11', '09:00', 'Africa/Addis_Ababa').toISOString()).toBe(
      '2027-01-11T06:00:00.000Z',
    );
    const night = shiftWindow('2027-03-27', '22:00', '02:00', 'Europe/London');
    // The clocks go forward at 01:00 on the 28th: 22:00 GMT to 02:00 BST is three hours.
    expect(night.startsAt.toISOString()).toBe('2027-03-27T22:00:00.000Z');
    expect(night.endsAt.toISOString()).toBe('2027-03-28T01:00:00.000Z');
  });
});

describe.skipIf(!databaseUrl)('courier workforce (database)', () => {
  const ctx = setup(databaseUrl ?? undefined);
  const api = () => request(ctx.app);
  const ops = asOps();
  const ada = asUser('00000000-0000-4000-8000-0000000000a1', 'Ada Rider');
  const adaCourier = asUser('00000000-0000-4000-8000-0000000000a1', 'Ada Rider', 'courier');
  const ben = asUser('00000000-0000-4000-8000-0000000000b1', 'Ben Biker');
  // Monday 11 January 2027, 08:00 in London (GMT).
  const MONDAY = new Date('2027-01-11T08:00:00Z');

  beforeEach(async () => {
    await resetDatabase(ctx.db);
    ctx.clock.now = MONDAY;
  });
  afterAll(() => ctx.db.$disconnect());

  async function zone(name = 'Soho') {
    const res = await api()
      .post('/ops/zones')
      .set(ops)
      .send({
        name,
        city: 'London',
        center: { lat: 51.5136, lng: -0.1365 },
        radiusKm: 4,
        timezone: 'Europe/London',
      })
      .expect(201);
    return res.body.id as string;
  }

  const apply = (as: Record<string, string>, zoneId: string, vehicle = 'bicycle') =>
    api()
      .post('/courier/application')
      .set(as)
      .send({ phone: '+44 7700 900000', zoneId, vehicle, about: 'Two years with a bike' });

  async function upload(as: Record<string, string>, courierId: string, kind: string) {
    const signature = await api().post('/courier/me/documents/signature').set(as).expect(200);
    expect(signature.body).toMatchObject({
      folder: `dishpatch/couriers/${courierId}`,
      type: 'authenticated',
    });
    const res = await api()
      .post('/courier/me/documents')
      .set(as)
      .send({ kind, publicId: `${signature.body.folder}/${kind}`, format: 'jpg' })
      .expect(201);
    return res.body.documents.find((d: { kind: string }) => d.kind === kind).id as string;
  }

  const move = (id: string, body: object) =>
    api().post(`/ops/couriers/${id}/transitions`).set(ops).send(body);

  /** Takes Ada from application to active. */
  async function activeCourier(zoneId: string) {
    const applied = await apply(ada, zoneId).expect(201);
    const id = applied.body.id as string;
    for (const kind of ['id_document', 'right_to_work']) {
      const doc = await upload(ada, id, kind);
      await api()
        .put(`/ops/documents/${doc}/review`)
        .set(ops)
        .send({ status: 'approved' })
        .expect(200);
    }
    for (const to of ['screening', 'documents_verified', 'trained', 'active']) {
      await move(id, { to }).expect(200);
    }
    return id;
  }

  async function shift(zoneId: string, start = '10:00', end = '14:00', capacity = 1) {
    const created = await api()
      .post('/ops/shifts')
      .set(ops)
      .send({ zoneId, date: '2027-01-11', start, end, capacity })
      .expect(201);
    await api()
      .post('/ops/shifts/publish')
      .set(ops)
      .send({ shiftIds: [created.body.id] })
      .expect(200);
    return created.body.id as string;
  }

  it('takes an applicant to active, on a shift, clocked in and available', async () => {
    const zoneId = await zone();
    // Applicants see active zones; staff accounts can't apply.
    expect((await api().get('/zones').set(ada).expect(200)).body).toHaveLength(1);
    await apply(ops, zoneId).expect(403);
    await api().get('/courier/me').set(ada).expect(404);

    // A motorbike needs a plate.
    await api()
      .post('/courier/application')
      .set(ada)
      .send({ phone: '+44 7700 900000', zoneId, vehicle: 'motorbike' })
      .expect(400);
    const applied = await apply(ada, zoneId).expect(201);
    expect(applied.body).toMatchObject({
      status: 'applied',
      availability: 'offline',
      missingDocuments: ['id_document', 'right_to_work'],
    });
    const id = applied.body.id as string;
    await apply(ada, zoneId).expect(409);

    // Documents: uploaded privately, reviewed by ops, opened through short-lived links.
    await api()
      .post('/courier/me/documents')
      .set(ada)
      .send({ kind: 'id_document', publicId: 'elsewhere/id', format: 'jpg' })
      .expect(400);
    const idDoc = await upload(ada, id, 'id_document');
    const rtw = await upload(ada, id, 'right_to_work');
    const link = await api().get(`/ops/documents/${idDoc}/link`).set(ops).expect(200);
    expect(link.body.url).toContain('/image/download?');
    expect(link.body.url).toContain('type=authenticated');
    expect(new Date(link.body.expiresAt).getTime()).toBe(MONDAY.getTime() + 600_000);
    await api().get(`/courier/me/documents/${idDoc}/link`).set(ada).expect(200);
    await api().get(`/courier/me/documents/${idDoc}/link`).set(ben).expect(404);
    await api().get(`/ops/documents/${idDoc}/link`).set(ada).expect(403);

    await move(id, { to: 'active' }).expect(409);
    await move(id, { to: 'screening' }).expect(200);
    const blocked = await move(id, { to: 'documents_verified' }).expect(409);
    expect(blocked.body.error.code).toBe('DOCUMENTS_MISSING');
    await api()
      .put(`/ops/documents/${idDoc}/review`)
      .set(ops)
      .send({ status: 'approved' })
      .expect(200);
    await api()
      .put(`/ops/documents/${rtw}/review`)
      .set(ops)
      .send({ status: 'rejected' })
      .expect(400);
    const rejected = await api()
      .put(`/ops/documents/${rtw}/review`)
      .set(ops)
      .send({ status: 'rejected', note: 'Blurry photo' })
      .expect(200);
    expect(rejected.body.missingDocuments).toEqual(['right_to_work']);
    // A new upload replaces the rejected one.
    const again = await upload(ada, id, 'right_to_work');
    await api()
      .put(`/ops/documents/${again}/review`)
      .set(ops)
      .send({ status: 'approved' })
      .expect(200);

    await move(id, { to: 'documents_verified' }).expect(200);
    await move(id, { to: 'trained' }).expect(200);
    const active = await move(id, { to: 'active' }).expect(200);
    expect(active.body).toMatchObject({ status: 'active', activatedAt: MONDAY.toISOString() });
    expect(active.body.history.map((h: { to: string }) => h.to)).toEqual([
      'applied',
      'screening',
      'documents_verified',
      'trained',
      'active',
    ]);
    expect(await outboxTypes(ctx.db)).toEqual(['courier.activated']);

    // A published shift today; Ada signs up from her home screen.
    const shiftId = await shift(zoneId);
    let home = await api().get('/courier/home').set(adaCourier).expect(200);
    expect(home.body.open.map((s: { id: string }) => s.id)).toEqual([shiftId]);
    home = await api().post(`/courier/shifts/${shiftId}/signup`).set(adaCourier).expect(200);
    expect(home.body.upcoming[0]).toMatchObject({
      id: shiftId,
      canClockIn: false,
      canCancel: false,
      assignment: { status: 'scheduled' },
    });

    // Too early, then 10 minutes before the start.
    await api().post(`/courier/shifts/${shiftId}/clock-in`).set(adaCourier).expect(409);
    ctx.clock.now = new Date('2027-01-11T09:50:00Z');
    home = await api().post(`/courier/shifts/${shiftId}/clock-in`).set(adaCourier).expect(200);
    expect(home.body.courier.availability).toBe('available');
    expect(home.body.current).toMatchObject({ id: shiftId, assignment: { status: 'clocked_in' } });

    // Ops see her available.
    const stats = await api().get('/ops/stats').set(ops).expect(200);
    expect(stats.body.byAvailability.available).toBe(1);
    expect(stats.body.byStatus.active).toBe(1);
    const roster = await api().get('/ops/couriers?availability=available').set(ops).expect(200);
    expect(roster.body.couriers).toEqual([
      expect.objectContaining({
        id,
        name: 'Ada Rider',
        documents: { approved: 2, required: 2, pending: 0 },
      }),
    ]);

    await api()
      .put('/courier/availability')
      .set(adaCourier)
      .send({ availability: 'break' })
      .expect(200);
    home = await api().post('/courier/clock-out').set(adaCourier).expect(200);
    expect(home.body.courier.availability).toBe('offline');
    expect(await outboxTypes(ctx.db)).toEqual([
      'courier.activated',
      'shift.published',
      'shift.started',
      'courier.availability_changed',
      'courier.availability_changed',
      'shift.ended',
      'courier.availability_changed',
    ]);
  });

  it('fills shifts up to capacity, without overlaps, and lets couriers drop them in time', async () => {
    const zoneId = await zone();
    const adaId = await activeCourier(zoneId);
    const morning = await shift(zoneId, '10:00', '14:00', 1);
    const overlapping = await shift(zoneId, '12:00', '16:00', 2);

    await api().post(`/courier/shifts/${morning}/signup`).set(adaCourier).expect(200);
    const clash = await api()
      .post(`/courier/shifts/${overlapping}/signup`)
      .set(adaCourier)
      .expect(409);
    expect(clash.body.error.code).toBe('SHIFT_OVERLAPS');

    // Ops can't put a second courier on a full shift, nor anyone not yet active.
    const benApplied = await apply(ben, zoneId).expect(201);
    await api()
      .post(`/ops/shifts/${morning}/assignments`)
      .set(ops)
      .send({ courierId: benApplied.body.id })
      .expect(409);

    // Within 12 hours of the start it's too late to drop.
    const late = await api()
      .delete(`/courier/shifts/${morning}/signup`)
      .set(adaCourier)
      .expect(409);
    expect(late.body.error.code).toBe('TOO_LATE_TO_DROP');
    await api().delete(`/ops/shifts/${morning}/assignments/${adaId}`).set(ops).expect(200);
    const listed = await api()
      .get('/ops/shifts')
      .query({ zoneId, from: '2027-01-11T00:00:00Z', to: '2027-01-12T00:00:00Z' })
      .set(ops)
      .expect(200);
    expect(listed.body.map((s: { filled: number }) => s.filled)).toEqual([0, 0]);
  });

  it('suspends: off the road and off every upcoming shift', async () => {
    const zoneId = await zone();
    const id = await activeCourier(zoneId);
    const now = await shift(zoneId, '08:00', '12:00');
    const later = await shift(zoneId, '18:00', '22:00');
    await api().post(`/ops/shifts/${now}/assignments`).set(ops).send({ courierId: id }).expect(201);
    await api()
      .post(`/ops/shifts/${later}/assignments`)
      .set(ops)
      .send({ courierId: id })
      .expect(201);
    await api().post(`/courier/shifts/${now}/clock-in`).set(adaCourier).expect(200);

    await move(id, { to: 'suspended' }).expect(400);
    const suspended = await move(id, { to: 'suspended', note: 'Late deliveries' }).expect(200);
    expect(suspended.body).toMatchObject({
      status: 'suspended',
      availability: 'offline',
      statusNote: 'Late deliveries',
    });
    const home = await api().get('/courier/home').set(adaCourier).expect(200);
    expect(home.body).toMatchObject({ current: null, upcoming: [] });
    await api().post(`/courier/shifts/${later}/signup`).set(adaCourier).expect(403);
    expect((await outboxTypes(ctx.db)).slice(-3)).toEqual([
      'shift.ended',
      'courier.availability_changed',
      'courier.suspended',
    ]);

    await move(id, { to: 'active' }).expect(200);
    const types = await outboxTypes(ctx.db);
    expect(types.filter((t) => t === 'courier.activated')).toHaveLength(2);
  });

  it('clocks out forgotten shifts and marks no-shows', async () => {
    const zoneId = await zone();
    const id = await activeCourier(zoneId);
    const worked = await shift(zoneId, '08:00', '09:00');
    const missed = await shift(zoneId, '09:00', '10:00');
    await api()
      .post(`/ops/shifts/${worked}/assignments`)
      .set(ops)
      .send({ courierId: id })
      .expect(201);
    await api()
      .post(`/ops/shifts/${missed}/assignments`)
      .set(ops)
      .send({ courierId: id })
      .expect(201);
    await api().post(`/courier/shifts/${worked}/clock-in`).set(adaCourier).expect(200);

    ctx.clock.now = new Date('2027-01-11T09:20:00Z');
    expect(await ctx.workforce.shifts.sweep()).toEqual({ clockedOut: 0, noShows: 0 });
    ctx.clock.now = new Date('2027-01-11T10:45:00Z');
    expect(await ctx.workforce.shifts.sweep()).toEqual({ clockedOut: 1, noShows: 1 });

    const courier = await api().get(`/ops/couriers/${id}`).set(ops).expect(200);
    expect(courier.body.availability).toBe('offline');
    const shifts = await api()
      .get('/ops/shifts')
      .query({ from: '2027-01-11T00:00:00Z', to: '2027-01-12T00:00:00Z' })
      .set(ops)
      .expect(200);
    expect(
      shifts.body.map((s: { assignments: { status: string }[] }) => s.assignments[0]!.status),
    ).toEqual(['completed', 'no_show']);
  });

  it('makes a week of draft shifts from templates, once', async () => {
    const zoneId = await zone();
    await api()
      .post('/ops/shift-templates')
      .set(ops)
      .send({
        zoneId,
        name: 'Lunch',
        weekdays: [0, 1, 2, 3, 4],
        start: '11:00',
        end: '15:00',
        capacity: 3,
      })
      .expect(201);
    await api()
      .post('/ops/shift-templates')
      .set(ops)
      .send({ zoneId, name: 'Late', weekdays: [4, 5], start: '22:00', end: '02:00', capacity: 2 })
      .expect(201);

    const first = await api()
      .post('/ops/shifts/generate')
      .set(ops)
      .send({ zoneId, weekStart: '2027-01-11' })
      .expect(200);
    expect(first.body.created).toBe(7);
    const again = await api()
      .post('/ops/shifts/generate')
      .set(ops)
      .send({ zoneId, weekStart: '2027-01-11' })
      .expect(200);
    expect(again.body.created).toBe(0);

    const week = await api()
      .get('/ops/shifts')
      .query({ zoneId, from: '2027-01-11T00:00:00Z', to: '2027-01-18T00:00:00Z' })
      .set(ops)
      .expect(200);
    expect(week.body.every((s: { status: string }) => s.status === 'draft')).toBe(true);
    const friday = week.body.find(
      (s: { startsAt: string }) => s.startsAt === '2027-01-15T22:00:00.000Z',
    );
    expect(friday.endsAt).toBe('2027-01-16T02:00:00.000Z');

    // Drafts aren't offered to couriers until published.
    const published = await api()
      .post('/ops/shifts/publish')
      .set(ops)
      .send({ shiftIds: week.body.map((s: { id: string }) => s.id) })
      .expect(200);
    expect(published.body.published).toBe(7);
  });

  it('keeps ops screens to ops', async () => {
    await api().get('/ops/couriers').set(ada).expect(403);
    await api().get('/ops/stats').set(adaCourier).expect(403);
    await api()
      .get('/ops/couriers')
      .set(asUser('00000000-0000-4000-8000-0000000000ad', 'Ann', 'platform_admin'))
      .expect(200);
  });
});
