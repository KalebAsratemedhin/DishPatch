import {
  ACCESS_TOKEN_AUDIENCE,
  ACCESS_TOKEN_ISSUER,
  HEADERS,
  REFRESH_COOKIE,
  type Actor,
} from '@dishpatch/contracts';
import { jwtVerify } from 'jose';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { asActor, jwtSecret, resetDatabase, setup, token, tokenFromEmail } from './helpers.js';

const databaseUrl = inject('databaseUrl');

/** The refresh cookie from a response, ready to send back. */
function refreshCookie(res: request.Response): string {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const cookie = cookies.find((c) => c.startsWith(`${REFRESH_COOKIE.name}=`));
  if (!cookie) throw new Error('No refresh cookie');
  return cookie.split(';')[0]!;
}

describe.skipIf(!databaseUrl)('auth (database)', () => {
  const ctx = setup(databaseUrl ?? undefined);
  const api = () => request(ctx.app);
  const internal = { [HEADERS.internalToken]: token };
  const alice = {
    name: 'Alice Baker',
    email: 'Alice@Example.com',
    password: 'correct horse battery',
  };

  beforeEach(async () => {
    await resetDatabase(ctx.db);
    ctx.emails.length = 0;
    ctx.revokedSessions.length = 0;
  });
  afterAll(() => ctx.db.$disconnect());

  const register = () => api().post('/auth/register').set(internal).send(alice);

  it('registers: access token, refresh cookie, verification email and user.registered event', async () => {
    const res = await register();
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({
      email: 'alice@example.com',
      name: 'Alice Baker',
      emailVerified: false,
      platformRole: null,
    });

    const { payload } = await jwtVerify(res.body.accessToken, new TextEncoder().encode(jwtSecret), {
      issuer: ACCESS_TOKEN_ISSUER,
      audience: ACCESS_TOKEN_AUDIENCE,
    });
    expect(payload).toMatchObject({ sub: res.body.user.id, email: 'alice@example.com' });

    const cookie = ([] as string[]).concat(res.headers['set-cookie'] ?? [])[0]!;
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain(`Path=${REFRESH_COOKIE.path}`);
    expect(ctx.emails[0]?.subject).toMatch(/Confirm your email/);

    const outbox = await ctx.db.outboxEvent.findMany();
    expect(outbox.map((e) => e.eventType)).toEqual(['user.registered']);
  });

  it('refuses a second account with the same email', async () => {
    await register();
    const res = await register();
    expect(res.status).toBe(409);
  });

  it('signs in with the right password only', async () => {
    await register();
    const ok = await api()
      .post('/auth/login')
      .set(internal)
      .send({ email: 'alice@example.com', password: alice.password });
    expect(ok.status).toBe(200);

    const wrong = await api()
      .post('/auth/login')
      .set(internal)
      .send({ email: 'alice@example.com', password: 'not the password' });
    expect(wrong.status).toBe(401);
    const unknown = await api()
      .post('/auth/login')
      .set(internal)
      .send({ email: 'nobody@example.com', password: alice.password });
    expect(unknown.status).toBe(401);
    expect(unknown.body.error.message).toBe(wrong.body.error.message);
  });

  it('rotates refresh tokens and revokes the session when an old one is replayed', async () => {
    const first = refreshCookie(await register());
    const refreshed = await api().post('/auth/refresh').set(internal).set('Cookie', first);
    expect(refreshed.status).toBe(200);
    const second = refreshCookie(refreshed);
    expect(second).not.toBe(first);

    // Replaying the rotated-out token, after the grace period, ends the session.
    await ctx.db.refreshToken.updateMany({
      where: { rotatedAt: { not: null } },
      data: { rotatedAt: new Date(Date.now() - 60_000) },
    });
    const replay = await api().post('/auth/refresh').set(internal).set('Cookie', first);
    expect(replay.status).toBe(401);
    expect(ctx.revokedSessions).toHaveLength(1);

    const afterTheft = await api().post('/auth/refresh').set(internal).set('Cookie', second);
    expect(afterTheft.status).toBe(401);
  });

  it('treats a replay within the grace period as a concurrent refresh', async () => {
    const first = refreshCookie(await register());
    await api().post('/auth/refresh').set(internal).set('Cookie', first);
    const again = await api().post('/auth/refresh').set(internal).set('Cookie', first);
    expect(again.status).toBe(401);
    expect(again.body.error.code).toBe('REFRESH_CONFLICT');
    expect(ctx.revokedSessions).toHaveLength(0);
  });

  it('signs out: the refresh token stops working and the session is denylisted', async () => {
    const cookie = refreshCookie(await register());
    const out = await api().post('/auth/logout').set(internal).set('Cookie', cookie);
    expect(out.status).toBe(204);
    expect(ctx.revokedSessions).toHaveLength(1);
    const res = await api().post('/auth/refresh').set(internal).set('Cookie', cookie);
    expect(res.status).toBe(401);
  });

  it('verifies the email with the emailed link, once', async () => {
    await register();
    const verifyToken = tokenFromEmail(ctx.emails, 'alice@example.com');
    const ok = await api().post('/auth/email/verify').set(internal).send({ token: verifyToken });
    expect(ok.status).toBe(204);
    const user = await ctx.db.user.findUniqueOrThrow({ where: { email: 'alice@example.com' } });
    expect(user.emailVerifiedAt).not.toBeNull();
    const again = await api().post('/auth/email/verify').set(internal).send({ token: verifyToken });
    expect(again.status).toBe(400);
  });

  it('resets the password and signs out every session', async () => {
    const cookie = refreshCookie(await register());
    const forgot = await api()
      .post('/auth/password/forgot')
      .set(internal)
      .send({ email: 'alice@example.com' });
    expect(forgot.status).toBe(202);
    const resetToken = tokenFromEmail(ctx.emails, 'alice@example.com');

    const reset = await api()
      .post('/auth/password/reset')
      .set(internal)
      .send({ token: resetToken, password: 'a brand new password' });
    expect(reset.status).toBe(204);
    expect(ctx.revokedSessions).toHaveLength(1);
    expect((await api().post('/auth/refresh').set(internal).set('Cookie', cookie)).status).toBe(
      401,
    );

    const login = await api()
      .post('/auth/login')
      .set(internal)
      .send({ email: 'alice@example.com', password: 'a brand new password' });
    expect(login.status).toBe(200);
  });

  it('answers forgot-password the same way for unknown emails', async () => {
    const res = await api()
      .post('/auth/password/forgot')
      .set(internal)
      .send({ email: 'nobody@example.com' });
    expect(res.status).toBe(202);
    expect(ctx.emails).toHaveLength(0);
  });

  it('returns the profile of the signed-in user', async () => {
    const { body } = await register();
    const actor: Actor = {
      kind: 'user',
      userId: body.user.id,
      sessionId: 'session',
      email: body.user.email,
      name: body.user.name,
      emailVerified: false,
      platformRole: null,
      organization: null,
    };
    const res = await api().get('/me').set(asActor(actor));
    expect(res.status).toBe(200);
    expect(res.body.email).toBe('alice@example.com');
    expect((await api().get('/me').set(internal)).status).toBe(401);
  });
});
