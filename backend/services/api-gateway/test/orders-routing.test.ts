import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createLogger } from '@dishpatch/common';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { apiKeyMayCall, isPublicRoute } from '../src/auth/routes.js';
import { serviceProxy } from '../src/proxy.js';

describe('order routes', () => {
  it('opens the public ordering API, and only for placing orders', () => {
    expect(isPublicRoute('POST', '/order/public/branches/abc/orders')).toBe(true);
    expect(isPublicRoute('GET', '/order/public/branches/abc/orders')).toBe(false);
    expect(isPublicRoute('POST', '/order/orders')).toBe(false);
  });

  it('lets orders:write keys use partner webhooks', () => {
    expect(apiKeyMayCall(['orders:write'], 'POST', '/order/partners/generic-webhook/orders')).toBe(
      true,
    );
    expect(apiKeyMayCall(['orders:read'], 'POST', '/order/partners/generic-webhook/orders')).toBe(
      false,
    );
    expect(apiKeyMayCall(['orders:write'], 'POST', '/order/orders/x/transitions')).toBe(true);
    expect(apiKeyMayCall(['orders:read'], 'GET', '/order/orders/stream')).toBe(true);
  });
});

describe('tracking and webhook routes', () => {
  it('opens tracking links and the email webhook, and nothing around them', () => {
    expect(isPublicRoute('GET', '/logistics/public/tracking/abc')).toBe(true);
    expect(isPublicRoute('GET', '/logistics/public/tracking/abc/stream')).toBe(true);
    expect(isPublicRoute('GET', '/logistics/public/tracking')).toBe(false);
    expect(isPublicRoute('PUT', '/logistics/public/tracking/abc')).toBe(false);
    expect(isPublicRoute('POST', '/insights/public/webhooks/brevo/secret')).toBe(true);
    expect(isPublicRoute('GET', '/insights/notifications')).toBe(false);
    expect(isPublicRoute('GET', '/order/public/reviews/abc')).toBe(true);
    expect(isPublicRoute('PUT', '/order/public/reviews/abc')).toBe(true);
    expect(isPublicRoute('DELETE', '/order/public/reviews/abc')).toBe(false);
    expect(isPublicRoute('GET', '/insights/analytics/report')).toBe(false);
  });
});

describe('streaming through the proxy', () => {
  let upstream: Server;
  let gateway: Server;
  let release: () => void = () => undefined;

  beforeAll(async () => {
    const service = express();
    service.get('/orders/stream', (req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write('event: order\ndata: {"n":1}\n\n');
      // The stream stays open until the test ends it.
      release = () => res.end();
      req.on('close', () => res.end());
    });
    upstream = service.listen(0);
    const app = express();
    app.use(
      '/api/order',
      serviceProxy({
        name: 'order',
        target: `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`,
        internalToken: 'token-123',
        logger: createLogger({ service: 'test', level: 'silent' }),
      }),
    );
    gateway = app.listen(0);
  });

  afterAll(() => {
    release();
    gateway.close();
    upstream.close();
  });

  it('passes events on as they are written, not when the stream ends', async () => {
    const port = (gateway.address() as AddressInfo).port;
    const controller = new AbortController();
    const response = await fetch(`http://127.0.0.1:${port}/api/order/orders/stream`, {
      signal: controller.signal,
    });
    const reader = response.body!.getReader();
    const first = await Promise.race([
      reader.read(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('buffered')), 2000)),
    ]);
    expect(new TextDecoder().decode(first.value)).toContain('event: order');
    controller.abort();
  });
});
