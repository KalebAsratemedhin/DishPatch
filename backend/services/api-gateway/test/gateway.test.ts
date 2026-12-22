import type { AddressInfo } from 'node:net';
import type { Redis } from '@dishpatch/cache';
import type { Server } from 'node:http';
import { createLogger, verifyActor } from '@dishpatch/common';
import {
  ACCESS_TOKEN_AUDIENCE,
  ACCESS_TOKEN_ISSUER,
  HEADERS,
  type ApiKeyVerification,
  type MembershipLookup,
} from '@dishpatch/contracts';
import express from 'express';
import { SignJWT } from 'jose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import { createEntitlementsLookup } from '../src/auth/lookups.js';
import { rateLimiter } from '../src/rate-limit.js';
import type { GatewayAuth } from '../src/auth/authenticate.js';
import { wakeServices } from '../src/wake.js';

const logger = createLogger({ service: 'test', level: 'silent' });
const token = 'test-internal-token-123';
const jwtSecret = 'test-jwt-secret-that-is-long-enough-1234';
const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
const USER = '33333333-3333-4333-8333-333333333333';

async function accessToken(
  overrides: { sid?: string; platformRole?: string | null; expiresIn?: string } = {},
) {
  return new SignJWT({
    sid: overrides.sid ?? 'session-1',
    email: 'olivia@example.com',
    name: 'Olivia',
    emailVerified: true,
    platformRole: overrides.platformRole ?? null,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(USER)
    .setIssuer(ACCESS_TOKEN_ISSUER)
    .setAudience(ACCESS_TOKEN_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(overrides.expiresIn ?? '15m')
    .sign(new TextEncoder().encode(jwtSecret));
}

/** Lookups as fakes: one member (USER in ORG as branch manager), one API key. */
const fakeAuth: GatewayAuth = {
  jwtSecret,
  isSessionRevoked: async (sid) => sid === 'revoked-session',
  verifyApiKey: async (key): Promise<ApiKeyVerification | null> =>
    key === 'dpk_good'
      ? { apiKeyId: 'key-1', organizationId: ORG, scopes: ['branches:read'] }
      : null,
  resolveMembership: async (userId, organizationId): Promise<MembershipLookup | null> =>
    userId === USER && organizationId === ORG ? { role: 'branch_manager', branchId: 'b-1' } : null,
};

describe('gateway proxy', () => {
  let upstream: Server;
  let upstreamUrl: string;

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.all('/{*path}', (req, res) => {
      res.json({
        method: req.method,
        path: req.path,
        body: req.body,
        internalToken: req.get(HEADERS.internalToken),
        correlationId: req.get(HEADERS.correlationId),
        actor: req.get(HEADERS.actor)
          ? verifyActor(req.get(HEADERS.actor)!, req.get(HEADERS.actorSignature) ?? '', token)
          : null,
        sawApiKey: Boolean(req.get(HEADERS.apiKey)),
        sawAuthorization: Boolean(req.get('authorization')),
      });
    });
    upstream = await new Promise<Server>((resolve) => {
      const server = app.listen(0, () => resolve(server));
    });
    upstreamUrl = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
  });

  afterAll(() => new Promise<void>((resolve) => upstream.close(() => resolve())));

  const gateway = () =>
    buildApp({
      logger,
      internalToken: token,
      corsOrigins: ['http://localhost:3000'],
      targets: { order: upstreamUrl, identity: upstreamUrl, merchant: 'http://127.0.0.1:1' },
      auth: fakeAuth,
    });

  const signedIn = async () => ({ authorization: `Bearer ${await accessToken()}` });

  it('forwards /api/<service>/* with the mount path stripped and the body intact', async () => {
    const res = await request(gateway())
      .post('/api/order/dev/ping')
      .set(await signedIn())
      .set(HEADERS.correlationId, 'corr-1')
      .send({ message: 'hi' });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      method: 'POST',
      path: '/dev/ping',
      body: { message: 'hi' },
      internalToken: token,
      correlationId: 'corr-1',
    });
  });

  it('overwrites an internal token sent by the client', async () => {
    const res = await request(gateway())
      .get('/api/order/x')
      .set(await signedIn())
      .set(HEADERS.internalToken, 'forged');
    expect(res.body.internalToken).toBe(token);
  });

  it('returns 502 when a service is unreachable', async () => {
    const res = await request(gateway())
      .get('/api/merchant/anything')
      .set(await signedIn());
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
  });

  it('returns 404 for unknown services', async () => {
    const res = await request(gateway())
      .get('/api/unknown/x')
      .set(await signedIn());
    expect(res.status).toBe(404);
  });

  it('allows the configured CORS origin', async () => {
    const res = await request(gateway()).get('/api/order/x').set('Origin', 'http://localhost:3000');
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3000');
  });
});

describe('gateway authentication and tenant scope', () => {
  let upstream: Server;
  let upstreamUrl: string;

  beforeAll(async () => {
    const app = express();
    app.all('/{*path}', (req, res) => {
      res.json({
        path: req.path,
        actor: req.get(HEADERS.actor)
          ? verifyActor(req.get(HEADERS.actor)!, req.get(HEADERS.actorSignature) ?? '', token)
          : null,
        sawApiKey: Boolean(req.get(HEADERS.apiKey)),
        sawAuthorization: Boolean(req.get('authorization')),
      });
    });
    upstream = await new Promise<Server>((resolve) => {
      const server = app.listen(0, () => resolve(server));
    });
    upstreamUrl = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
  });

  afterAll(() => new Promise<void>((resolve) => upstream.close(() => resolve())));

  const api = () =>
    request(
      buildApp({
        logger,
        internalToken: token,
        corsOrigins: [],
        targets: { identity: upstreamUrl, merchant: upstreamUrl },
        auth: fakeAuth,
      }),
    );

  it('lets public routes through without a caller', async () => {
    const res = await api().post('/api/identity/auth/login').send({});
    expect(res.status).toBe(200);
    expect(res.body.actor).toBeNull();
    expect((await api().get('/api/merchant/invitations/lookup/abc')).status).toBe(200);
    expect((await api().get('/api/merchant/public/branches/abc/menu')).status).toBe(200);
    expect((await api().post('/api/merchant/public/branches/abc/menu')).status).toBe(401);
  });

  it('ignores a stale token on public routes (e.g. refreshing)', async () => {
    const res = await api()
      .post('/api/identity/auth/refresh')
      .set('authorization', 'Bearer not-a-jwt');
    expect(res.status).toBe(200);
  });

  it('rejects private routes without a valid, live token', async () => {
    expect((await api().get('/api/merchant/branches')).status).toBe(401);
    const bad = await api().get('/api/merchant/branches').set('authorization', 'Bearer nope');
    expect(bad.body.error.code).toBe('TOKEN_INVALID');
    const expired = await accessToken({ expiresIn: '-1m' });
    expect(
      (await api().get('/api/merchant/branches').set('authorization', `Bearer ${expired}`)).status,
    ).toBe(401);
    const revoked = await accessToken({ sid: 'revoked-session' });
    expect(
      (await api().get('/api/merchant/branches').set('authorization', `Bearer ${revoked}`)).status,
    ).toBe(401);
  });

  it('passes a signed actor and strips credentials', async () => {
    const res = await api()
      .get('/api/identity/me')
      .set('authorization', `Bearer ${await accessToken()}`)
      .set(HEADERS.actor, 'forged')
      .set(HEADERS.actorSignature, 'forged');
    expect(res.body.actor).toMatchObject({ kind: 'user', userId: USER, organization: null });
    expect(res.body.sawAuthorization).toBe(false);
  });

  it('scopes requests to organizations the user belongs to', async () => {
    const auth = { authorization: `Bearer ${await accessToken()}` };
    const member = await api()
      .get('/api/merchant/branches')
      .set(auth)
      .set(HEADERS.organizationId, ORG);
    expect(member.body.actor.organization).toEqual({
      id: ORG,
      role: 'branch_manager',
      branchId: 'b-1',
    });

    const outsider = await api()
      .get('/api/merchant/branches')
      .set(auth)
      .set(HEADERS.organizationId, OTHER_ORG);
    expect(outsider.status).toBe(403);

    const garbage = await api()
      .get('/api/merchant/branches')
      .set(auth)
      .set(HEADERS.organizationId, 'not-a-uuid');
    expect(garbage.status).toBe(400);
  });

  it('lets platform admins act in any organization, and alone on /admin routes', async () => {
    const admin = {
      authorization: `Bearer ${await accessToken({ platformRole: 'platform_admin' })}`,
    };
    const res = await api()
      .get('/api/merchant/branches')
      .set(admin)
      .set(HEADERS.organizationId, OTHER_ORG);
    expect(res.body.actor.organization).toEqual({ id: OTHER_ORG, role: null, branchId: null });
    expect((await api().get('/api/merchant/admin/organizations').set(admin)).status).toBe(200);
    const user = { authorization: `Bearer ${await accessToken()}` };
    expect((await api().get('/api/merchant/admin/organizations').set(user)).status).toBe(403);
  });

  it('limits API keys to their scopes and organization', async () => {
    const ok = await api().get('/api/merchant/branches').set(HEADERS.apiKey, 'dpk_good');
    expect(ok.body.actor).toEqual({
      kind: 'api_key',
      apiKeyId: 'key-1',
      scopes: ['branches:read'],
      organization: { id: ORG, role: null, branchId: null },
    });
    expect(ok.body.sawApiKey).toBe(false);

    expect((await api().get('/api/merchant/members').set(HEADERS.apiKey, 'dpk_good')).status).toBe(
      403,
    );
    expect(
      (
        await api()
          .get('/api/merchant/branches')
          .set(HEADERS.apiKey, 'dpk_good')
          .set(HEADERS.organizationId, OTHER_ORG)
      ).status,
    ).toBe(403);
    expect((await api().get('/api/merchant/branches').set(HEADERS.apiKey, 'dpk_bad')).status).toBe(
      401,
    );
  });

  it('never forwards internal routes', async () => {
    const res = await api()
      .get(`/api/merchant/internal/memberships/${USER}/${ORG}`)
      .set('authorization', `Bearer ${await accessToken()}`);
    expect(res.status).toBe(404);
  });
});

describe('wakeServices', () => {
  it('pings every service only after an idle period', async () => {
    const fetchFn = vi.fn(async (_url: string) => new Response('ok'));
    const middleware = wakeServices({
      targets: ['http://a', 'http://b/'],
      idleMs: 60_000,
      logger,
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    const next = vi.fn();
    const call = () => middleware({} as never, {} as never, next);

    call();
    expect(fetchFn.mock.calls.map(([url]) => url)).toEqual(['http://a/health', 'http://b/health']);

    call(); // Not idle: no new pings.
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(next).toHaveBeenCalledTimes(2);
  });
});

describe('clientIpResolver', () => {
  it('believes the forwarded visitor IP only with the proxy secret', async () => {
    const { clientIpResolver } = await import('../src/rate-limit.js');
    const resolve = clientIpResolver('proxy-secret-1234567');
    const req = (headers: Record<string, string>) =>
      ({ ip: '10.0.0.1', get: (name: string) => headers[name] }) as never;
    expect(
      resolve(
        req({ 'x-dishpatch-proxy': 'proxy-secret-1234567', 'x-dishpatch-client-ip': '1.2.3.4' }),
      ),
    ).toBe('1.2.3.4');
    expect(resolve(req({ 'x-dishpatch-proxy': 'wrong', 'x-dishpatch-client-ip': '1.2.3.4' }))).toBe(
      '10.0.0.1',
    );
    expect(resolve(req({ 'x-dishpatch-client-ip': '1.2.3.4' }))).toBe('10.0.0.1');
  });
});

describe('plan lookups', () => {
  /** Just enough Redis for the cache. */
  const memoryRedis = () => {
    const store = new Map<string, string>();
    return {
      store,
      redis: {
        get: async (key: string) => store.get(key) ?? null,
        set: async (key: string, value: string) => void store.set(key, value),
      } as unknown as Redis,
    };
  };

  it('asks merchant once, then uses the cached plan', async () => {
    let calls = 0;
    const app = express();
    app.get('/internal/entitlements/:id', (_req, res) => {
      calls += 1;
      res.json({ plan: 'growth', apiRequestsPerMinute: 1200 });
    });
    const server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    const { redis } = memoryRedis();
    const lookup = createEntitlementsLookup({
      redis,
      logger,
      internalToken: token,
      merchantUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    });
    expect(await lookup(ORG)).toMatchObject({ apiRequestsPerMinute: 1200 });
    expect(await lookup(ORG)).toMatchObject({ plan: 'growth' });
    expect(calls).toBe(1);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('gives no answer, rather than an error, when merchant is down', async () => {
    const { redis, store } = memoryRedis();
    const lookup = createEntitlementsLookup({
      redis,
      logger,
      internalToken: token,
      merchantUrl: 'http://127.0.0.1:1',
    });
    expect(await lookup(ORG)).toBeNull();
    expect(store.size).toBe(0);
  });

  it('limits by the number it is given for the caller', async () => {
    let count = 0;
    const app = express();
    app.use(
      rateLimiter({
        redis: { eval: async () => [++count, 60] } as unknown as Redis,
        limitPerMinute: async () => 1,
        key: () => 'bucket',
        logger,
      }),
      (_req, res) => void res.json({}),
    );
    expect((await request(app).get('/').expect(200)).headers['ratelimit-limit']).toBe('1');
    await request(app).get('/').expect(429);
  });

  it('lets Stripe’s webhook through without signing in', async () => {
    const app = buildApp({
      logger,
      internalToken: token,
      corsOrigins: [],
      targets: { merchant: 'http://127.0.0.1:1' },
      auth: fakeAuth,
    });
    await request(app).post('/api/merchant/public/webhooks/stripe').expect(502);
    await request(app).post('/api/merchant/billing/card').expect(401);
  });
});
