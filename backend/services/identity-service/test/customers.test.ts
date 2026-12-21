import {
  ACCESS_TOKEN_AUDIENCE,
  ACCESS_TOKEN_ISSUER,
  CUSTOMER_REFRESH_COOKIE,
  CUSTOMER_TOKEN_AUDIENCE,
  HEADERS,
  type Actor,
} from '@dishpatch/contracts';
import { jwtVerify } from 'jose';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { asActor, jwtSecret, resetDatabase, setup, token } from './helpers.js';

const databaseUrl = inject('databaseUrl');

function refreshCookie(res: request.Response): string {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const cookie = cookies.find((c) => c.startsWith(`${CUSTOMER_REFRESH_COOKIE.name}=`));
  if (!cookie) throw new Error('No customer refresh cookie');
  return cookie.split(';')[0]!;
}

describe.skipIf(!databaseUrl)('customer accounts (database)', () => {
  const ctx = setup(databaseUrl ?? undefined);
  const api = () => request(ctx.app);
  const internal = { [HEADERS.internalToken]: token };
  const cara = { name: 'Cara Diner', email: 'Cara@Example.com', password: 'correct horse battery' };
  const secret = new TextEncoder().encode(jwtSecret);

  beforeEach(async () => {
    await resetDatabase(ctx.db);
    ctx.revokedSessions.length = 0;
  });
  afterAll(() => ctx.db.$disconnect());

  const register = () => api().post('/customer/auth/register').set(internal).send(cara);
  const asCustomer = (id: string, sessionId = 's'): Actor => ({
    kind: 'customer',
    customerId: id,
    sessionId,
    email: 'cara@example.com',
    name: 'Cara Diner',
    organization: null,
  });

  it('registers with a customer-only token and its own cookie', async () => {
    const res = await register().expect(201);
    expect(res.body.customer).toEqual({
      id: expect.any(String),
      email: 'cara@example.com',
      name: 'Cara Diner',
      phone: null,
    });
    const { payload } = await jwtVerify(res.body.accessToken, secret, {
      issuer: ACCESS_TOKEN_ISSUER,
      audience: CUSTOMER_TOKEN_AUDIENCE,
    });
    expect(payload.sub).toBe(res.body.customer.id);
    // Never valid as a staff token.
    await expect(
      jwtVerify(res.body.accessToken, secret, {
        issuer: ACCESS_TOKEN_ISSUER,
        audience: ACCESS_TOKEN_AUDIENCE,
      }),
    ).rejects.toThrow();
    const cookie = ([] as string[]).concat(res.headers['set-cookie'] ?? [])[0]!;
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain(`Path=${CUSTOMER_REFRESH_COOKIE.path}`);

    await register().expect(409);
  });

  it('keeps customers apart from staff: the same email can have both', async () => {
    await api()
      .post('/auth/register')
      .set(internal)
      .send({ name: 'Cara Staff', email: cara.email, password: cara.password })
      .expect(201);
    await register().expect(201);
    expect(await ctx.db.user.count()).toBe(1);
    expect(await ctx.db.customer.count()).toBe(1);
  });

  it('signs in, refreshes with rotation, and signs out', async () => {
    await register();
    await api()
      .post('/customer/auth/login')
      .set(internal)
      .send({ email: cara.email, password: 'wrong password!' })
      .expect(401);
    const login = await api()
      .post('/customer/auth/login')
      .set(internal)
      .send({ email: 'cara@example.com', password: cara.password })
      .expect(200);

    const refreshed = await api()
      .post('/customer/auth/refresh')
      .set(internal)
      .set('Cookie', refreshCookie(login))
      .expect(200);
    expect(refreshed.body.customer.email).toBe('cara@example.com');
    // Staff refresh doesn't accept a customer cookie.
    await api().post('/auth/refresh').set(internal).set('Cookie', refreshCookie(login)).expect(401);

    await api()
      .post('/customer/auth/logout')
      .set(internal)
      .set('Cookie', refreshCookie(refreshed))
      .expect(204);
    expect(ctx.revokedSessions).toHaveLength(1);
    await api()
      .post('/customer/auth/refresh')
      .set(internal)
      .set('Cookie', refreshCookie(refreshed))
      .expect(401);
  });

  it('reads and updates the profile, for customers only', async () => {
    const id = (await register()).body.customer.id as string;
    const me = await api()
      .get('/customer/me')
      .set(asActor(asCustomer(id)))
      .expect(200);
    expect(me.body.phone).toBeNull();
    const updated = await api()
      .patch('/customer/me')
      .set(asActor(asCustomer(id)))
      .send({ name: 'Cara D.', phone: '+44 20 7946 0000' })
      .expect(200);
    expect(updated.body).toMatchObject({ name: 'Cara D.', phone: '+44 20 7946 0000' });

    await api().get('/customer/me').set(internal).expect(401);
    const staff: Actor = {
      kind: 'user',
      userId: id,
      sessionId: 's',
      email: 'x@example.com',
      name: 'X',
      emailVerified: true,
      platformRole: null,
      organization: null,
    };
    await api().get('/customer/me').set(asActor(staff)).expect(403);
  });
});
