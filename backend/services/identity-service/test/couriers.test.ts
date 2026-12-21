import { courierActivated, createEvent, HEADERS, REFRESH_COOKIE } from '@dishpatch/contracts';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { onCourierActivated } from '../src/consumers/couriers.js';
import { resetDatabase, setup, token } from './helpers.js';

const databaseUrl = inject('databaseUrl');

describe.skipIf(!databaseUrl)('courier role (database)', () => {
  const ctx = setup(databaseUrl ?? undefined);
  const api = () => request(ctx.app);
  const internal = { [HEADERS.internalToken]: token };

  beforeEach(() => resetDatabase(ctx.db));
  afterAll(() => ctx.db.$disconnect());

  const activated = (userId: string) =>
    createEvent(
      courierActivated,
      { courierId: userId, userId, zoneId: userId, vehicle: 'bicycle', reinstated: false },
      { producer: 'logistics-service' },
    );

  it('grants the courier role on activation, once, and the next refresh carries it', async () => {
    const res = await api()
      .post('/auth/register')
      .set(internal)
      .send({ name: 'Ada Rider', email: 'ada@example.com', password: 'correct horse battery' })
      .expect(201);
    const userId = res.body.user.id as string;
    expect(res.body.user.platformRole).toBeNull();

    const event = activated(userId);
    expect(await onCourierActivated(ctx.db, event)).toBe(true);
    // Redelivered: skipped.
    expect(await onCourierActivated(ctx.db, event)).toBe(false);

    const cookie = ([] as string[])
      .concat(res.headers['set-cookie'] ?? [])
      .find((c) => c.startsWith(`${REFRESH_COOKIE.name}=`))!
      .split(';')[0]!;
    const refreshed = await api()
      .post('/auth/refresh')
      .set(internal)
      .set('Cookie', cookie)
      .expect(200);
    expect(refreshed.body.user.platformRole).toBe('courier');
  });

  it('leaves staff roles alone', async () => {
    const staff = await ctx.db.user.create({
      data: {
        email: 'ops@example.com',
        name: 'Olu',
        passwordHash: 'x',
        platformRole: 'ops_dispatcher',
      },
    });
    expect(await onCourierActivated(ctx.db, activated(staff.id))).toBe(false);
    expect((await ctx.db.user.findUniqueOrThrow({ where: { id: staff.id } })).platformRole).toBe(
      'ops_dispatcher',
    );
  });
});
