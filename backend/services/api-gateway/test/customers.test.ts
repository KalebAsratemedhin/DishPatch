import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createLogger, verifyActor } from '@dishpatch/common';
import { ACCESS_TOKEN_ISSUER, CUSTOMER_TOKEN_AUDIENCE, HEADERS } from '@dishpatch/contracts';
import express from 'express';
import { SignJWT } from 'jose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import type { GatewayAuth } from '../src/auth/authenticate.js';
import { customerMayCall, isPublicRoute } from '../src/auth/routes.js';

const logger = createLogger({ service: 'test', level: 'silent' });
const token = 'test-internal-token-123';
const jwtSecret = 'test-jwt-secret-that-is-long-enough-1234';
const CUSTOMER = '44444444-4444-4444-8444-444444444444';
const BRANCH = '55555555-5555-4555-8555-555555555555';

const customerToken = (sid = 'customer-session') =>
  new SignJWT({ sid, email: 'cara@example.com', name: 'Cara' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(CUSTOMER)
    .setIssuer(ACCESS_TOKEN_ISSUER)
    .setAudience(CUSTOMER_TOKEN_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(new TextEncoder().encode(jwtSecret));

const fakeAuth: GatewayAuth = {
  jwtSecret,
  isSessionRevoked: async (sid) => sid === 'revoked-session',
  verifyApiKey: async () => null,
  resolveMembership: async () => ({ role: 'org_owner', branchId: null }),
};

describe('customer routes', () => {
  it('opens customer sign-up/in, discovery, and only customer routes for customer tokens', () => {
    expect(isPublicRoute('POST', '/identity/customer/auth/login')).toBe(true);
    expect(isPublicRoute('POST', '/identity/customer/auth/refresh')).toBe(true);
    expect(isPublicRoute('GET', '/merchant/public/restaurants')).toBe(true);
    expect(customerMayCall('GET', '/identity/customer/me')).toBe(true);
    expect(customerMayCall('GET', '/order/customer/orders')).toBe(true);
    expect(customerMayCall('GET', `/order/customer/orders/${BRANCH}`)).toBe(true);
    expect(customerMayCall('POST', `/order/public/branches/${BRANCH}/orders`)).toBe(true);
    expect(customerMayCall('PUT', '/identity/customer/me/password')).toBe(true);
    expect(customerMayCall('DELETE', `/identity/customer/me/addresses/${BRANCH}`)).toBe(true);
    expect(customerMayCall('PUT', `/order/customer/orders/${BRANCH}/review`)).toBe(true);
    expect(isPublicRoute('GET', `/order/public/restaurants/${BRANCH}/reviews`)).toBe(true);
    expect(isPublicRoute('GET', '/order/public/ratings')).toBe(true);
    // Paying for an order, guests included.
    expect(isPublicRoute('GET', '/order/public/branches/b1/payment-options')).toBe(true);
    expect(isPublicRoute('POST', '/order/public/branches/b1/delivery-quote')).toBe(true);
    expect(isPublicRoute('GET', '/order/public/payments/some-token')).toBe(true);
    expect(isPublicRoute('POST', '/order/public/webhooks/stripe')).toBe(true);
    // Placing a delivery address on the map at checkout, guests included.
    expect(isPublicRoute('GET', '/merchant/public/geocoding/search')).toBe(true);
    expect(isPublicRoute('GET', '/merchant/public/geocoding/reverse')).toBe(true);
    expect(customerMayCall('GET', '/merchant/public/geocoding/search')).toBe(true);
    expect(isPublicRoute('GET', '/merchant/geocoding/search')).toBe(false);
    expect(customerMayCall('DELETE', `/order/customer/orders/${BRANCH}/review`)).toBe(false);
    expect(customerMayCall('GET', '/order/orders')).toBe(false);
    expect(customerMayCall('GET', '/merchant/branches')).toBe(false);
    expect(customerMayCall('GET', '/identity/me')).toBe(false);
  });
});

describe('customer tokens at the gateway', () => {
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
      corsOrigins: [],
      targets: { order: upstreamUrl, identity: upstreamUrl, merchant: upstreamUrl },
      auth: fakeAuth,
    });
  const asCustomer = async (sid?: string) => ({
    authorization: `Bearer ${await customerToken(sid)}`,
  });

  it('passes a customer actor to customer routes', async () => {
    const res = await request(gateway())
      .get('/api/order/customer/orders')
      .set(await asCustomer())
      .expect(200);
    expect(res.body.actor).toEqual({
      kind: 'customer',
      customerId: CUSTOMER,
      sessionId: 'customer-session',
      email: 'cara@example.com',
      name: 'Cara',
      organization: null,
    });
  });

  it('links public orders to a signed-in customer, and keeps guests anonymous', async () => {
    const path = `/api/order/public/branches/${BRANCH}/orders`;
    const signedIn = await request(gateway())
      .post(path)
      .set(await asCustomer())
      .expect(200);
    expect(signedIn.body.actor.kind).toBe('customer');
    const guest = await request(gateway()).post(path).expect(200);
    expect(guest.body.actor).toBeNull();
  });

  it('refuses customer tokens everywhere else, even with an organization header', async () => {
    for (const path of ['/api/order/orders', '/api/merchant/branches', '/api/identity/me']) {
      const res = await request(gateway())
        .get(path)
        .set(await asCustomer())
        .set(HEADERS.organizationId, '11111111-1111-4111-8111-111111111111');
      expect(res.status, path).toBe(403);
    }
  });

  it('rejects signed-out customer sessions', async () => {
    const res = await request(gateway())
      .get('/api/identity/customer/me')
      .set(await asCustomer('revoked-session'));
    expect(res.status).toBe(401);
  });
});
