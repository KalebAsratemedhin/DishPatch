import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createLogger } from '@dishpatch/common';
import { HEADERS } from '@dishpatch/contracts';
import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import { wakeServices } from '../src/wake.js';

const logger = createLogger({ service: 'test', level: 'silent' });
const token = 'test-internal-token-123';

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
      targets: { order: upstreamUrl, merchant: 'http://127.0.0.1:1' },
    });

  it('forwards /api/<service>/* with the mount path stripped and the body intact', async () => {
    const res = await request(gateway())
      .post('/api/order/dev/ping')
      .set(HEADERS.correlationId, 'corr-1')
      .send({ message: 'hi' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      method: 'POST',
      path: '/dev/ping',
      body: { message: 'hi' },
      internalToken: token,
      correlationId: 'corr-1',
    });
  });

  it('overwrites an internal token sent by the client', async () => {
    const res = await request(gateway()).get('/api/order/x').set(HEADERS.internalToken, 'forged');
    expect(res.body.internalToken).toBe(token);
  });

  it('returns 502 when a service is unreachable', async () => {
    const res = await request(gateway()).get('/api/merchant/anything');
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
  });

  it('returns 404 for unknown services', async () => {
    const res = await request(gateway()).get('/api/unknown/x');
    expect(res.status).toBe(404);
  });

  it('allows the configured CORS origin', async () => {
    const res = await request(gateway()).get('/api/order/x').set('Origin', 'http://localhost:3000');
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3000');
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
