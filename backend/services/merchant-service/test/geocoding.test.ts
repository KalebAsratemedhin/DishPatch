import { createLogger } from '@dishpatch/common';
import type { Redis } from '@dishpatch/cache';
import { HEADERS } from '@dishpatch/contracts';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createNominatimGeocoder, toAddress } from '../src/infra/geocoder.js';
import { as, setup, token, user } from './helpers.js';

describe('geocoding routes', () => {
  const olivia = user('Olivia');

  it('searches addresses for signed-in users', async () => {
    const { app } = setup();
    const res = await request(app)
      .get('/geocoding/search')
      .query({ q: '10 Greek Street' })
      .set(as(olivia));
    expect(res.status).toBe(200);
    expect(res.body[0]).toMatchObject({ address: { line1: '10 Greek Street', city: 'London' } });
  });

  it('validates the query and needs a signed-in user', async () => {
    const { app } = setup();
    expect(
      (await request(app).get('/geocoding/search').query({ q: 'ab' }).set(as(olivia))).status,
    ).toBe(400);
    // Through the gateway but with no signed-in user.
    const anonymous = await request(app)
      .get('/geocoding/search')
      .query({ q: 'Greek Street' })
      .set(HEADERS.internalToken, token);
    expect(anonymous.status).toBe(401);
  });

  it('reverse-geocodes a map position, or 404s', async () => {
    const { app } = setup();
    const found = await request(app)
      .get('/geocoding/reverse')
      .query({ lat: 51.5, lng: -0.13 })
      .set(as(olivia));
    expect(found.body.location).toEqual({ lat: 51.5, lng: -0.13 });
    const sea = await request(app)
      .get('/geocoding/reverse')
      .query({ lat: 0, lng: 0 })
      .set(as(olivia));
    expect(sea.status).toBe(404);
    const bad = await request(app)
      .get('/geocoding/reverse')
      .query({ lat: 91, lng: 0 })
      .set(as(olivia));
    expect(bad.status).toBe(400);
  });

  it('looks up addresses without signing in for customers placing a delivery pin', async () => {
    const ctx = setup();
    const guest = await request(ctx.app)
      .get('/public/geocoding/search')
      .query({ q: '10 Greek Street' })
      .set(HEADERS.internalToken, token);
    expect(guest.status).toBe(200);
    expect(guest.body[0]).toMatchObject({ address: { city: 'London' } });
    const pin = await request(ctx.app)
      .get('/public/geocoding/reverse')
      .query({ lat: 51.5, lng: -0.13 })
      .set(HEADERS.internalToken, token);
    expect(pin.body.location).toEqual({ lat: 51.5, lng: -0.13 });
    // Guests are limited per IP at the gateway; signed-in callers still per account here.
    ctx.limitedUsers.add(olivia.userId);
    const limited = await request(ctx.app)
      .get('/public/geocoding/search')
      .query({ q: 'Greek Street' })
      .set(as(olivia));
    expect(limited.status).toBe(429);
  });

  it('limits lookups per user', async () => {
    const ctx = setup();
    ctx.limitedUsers.add(olivia.userId);
    const res = await request(ctx.app)
      .get('/geocoding/search')
      .query({ q: 'Greek Street' })
      .set(as(olivia));
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('TOO_MANY_LOOKUPS');
  });
});

/** In-memory stand-in for the two Redis calls the geocoder makes. */
function fakeRedis() {
  const store = new Map<string, string>();
  return {
    store,
    redis: {
      get: async (key: string) => store.get(key) ?? null,
      set: async (key: string, value: string) => void store.set(key, value),
    } as unknown as Redis,
  };
}

const soho = {
  lat: '51.5144',
  lon: '-0.1310',
  display_name: '10, Greek Street, Soho, London, W1D 4DH, United Kingdom',
  address: {
    house_number: '10',
    road: 'Greek Street',
    suburb: 'Soho',
    city: 'London',
    postcode: 'W1D 4DH',
    country: 'United Kingdom',
  },
};

describe('Nominatim geocoder', () => {
  const logger = createLogger({ service: 'test', level: 'silent' });

  it('maps address parts to a street line, city, postal code and country', () => {
    expect(toAddress(soho)).toEqual({
      line1: '10 Greek Street',
      line2: undefined,
      city: 'London',
      postalCode: 'W1D 4DH',
      country: 'United Kingdom',
    });
    // A village and a named place without a street.
    expect(
      toAddress({
        lat: '0',
        lon: '0',
        name: 'Old Mill',
        display_name: 'Old Mill, Ashby, England',
        address: { village: 'Ashby', country: 'United Kingdom' },
      }),
    ).toMatchObject({ line1: 'Old Mill', city: 'Ashby' });
  });

  it('caches hits, sends the browser language and an identifying User-Agent', async () => {
    const { redis } = fakeRedis();
    const calls: { url: string; headers: Record<string, string> }[] = [];
    const geocoder = createNominatimGeocoder({
      redis,
      baseUrl: 'https://nominatim.test',
      userAgent: 'Dishpatch/test',
      logger,
      fetchFn: (async (url: URL, init: RequestInit) => {
        calls.push({ url: String(url), headers: init.headers as Record<string, string> });
        return Response.json([soho]);
      }) as typeof fetch,
    });

    const first = await geocoder.search('10 Greek Street', { language: 'en-GB,en;q=0.9' });
    const again = await geocoder.search('10 greek street ', { language: 'en-GB,en;q=0.9' });
    expect(first).toEqual(again);
    expect(first[0]).toMatchObject({ location: { lat: 51.5144, lng: -0.131 } });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toContain('accept-language=en-GB%2Cen');
    expect(calls[0]!.headers['user-agent']).toBe('Dishpatch/test');
  });

  it('refuses when too many lookups are waiting', async () => {
    const { redis } = fakeRedis();
    let release!: () => void;
    const blocked = new Promise<void>((resolve) => (release = resolve));
    const geocoder = createNominatimGeocoder({
      redis,
      baseUrl: 'https://nominatim.test',
      userAgent: 'Dishpatch/test',
      logger,
      fetchFn: (async () => {
        await blocked;
        return Response.json([]);
      }) as typeof fetch,
    });

    const pending = Array.from({ length: 20 }, (_, i) => geocoder.search(`street ${i}`));
    await expect(geocoder.search('one too many')).rejects.toMatchObject({ code: 'GEOCODER_BUSY' });
    release();
    pending.forEach((p) => p.catch(() => undefined));
  });
});
