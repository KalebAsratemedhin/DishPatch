import { HEADERS } from '@dishpatch/contracts';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { distanceKm } from '../src/modules/orders/geo.js';
import { setup, token } from './helpers.js';

describe('order-service app', () => {
  it('serves /health', async () => {
    const res = await request(setup().app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.service).toBe('order-service');
  });

  it('requires the internal token', async () => {
    const res = await request(setup().app).post('/dev/ping').send({});
    expect(res.status).toBe(401);
  });

  it('accepts dev pings', async () => {
    const res = await request(setup().app)
      .post('/dev/ping')
      .set(HEADERS.internalToken, token)
      .send({ message: 'hello' });
    expect(res.status).toBe(202);
  });

  it('measures distances', () => {
    // Soho to King's Cross is about 2.3 km.
    const km = distanceKm({ lat: 51.5136, lng: -0.1365 }, { lat: 51.5308, lng: -0.1238 });
    expect(km).toBeGreaterThan(2);
    expect(km).toBeLessThan(2.5);
  });
});
