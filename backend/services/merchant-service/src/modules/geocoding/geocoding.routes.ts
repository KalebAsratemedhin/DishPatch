import { NotFoundError, parseQuery, requireUser, validateBody } from '@dishpatch/common';
import type { Request } from 'express';
import { addressSchema, geocodeSearchQuery, reverseGeocodeQuery } from '@dishpatch/contracts';
import { Router } from 'express';
import type { GeocodingService } from './geocoding.service.js';

/** Any signed-in user (onboarding places a branch before the organization has any). */
export function geocodingRoutes(geocoding: GeocodingService) {
  const router = Router();

  router.get('/geocoding/search', async (req, res) => {
    const { userId } = requireUser(req);
    const { q } = parseQuery(geocodeSearchQuery, req.query);
    res.json(await geocoding.search(userId, q, req.get('accept-language')));
  });

  router.get('/geocoding/reverse', async (req, res) => {
    const { userId } = requireUser(req);
    const point = parseQuery(reverseGeocodeQuery, req.query);
    const place = await geocoding.reverse(userId, point, req.get('accept-language'));
    if (!place) throw new NotFoundError('No address at this position');
    res.json(place);
  });

  return router;
}

/**
 * The same lookups without signing in, for customers placing a delivery address on the map at
 * checkout (guests included). The gateway limits these per IP.
 */
export function publicGeocodingRoutes(geocoding: GeocodingService) {
  const router = Router();
  // Signed in: also limited per account (guests only per IP).
  const userOf = (req: Request) =>
    req.actor?.kind === 'user'
      ? req.actor.userId
      : req.actor?.kind === 'customer'
        ? `customer:${req.actor.customerId}`
        : null;

  router.get('/public/geocoding/search', async (req, res) => {
    const { q } = parseQuery(geocodeSearchQuery, req.query);
    res.json(await geocoding.search(userOf(req), q, req.get('accept-language')));
  });

  router.get('/public/geocoding/reverse', async (req, res) => {
    const point = parseQuery(reverseGeocodeQuery, req.query);
    const place = await geocoding.reverse(userOf(req), point, req.get('accept-language'));
    if (!place) throw new NotFoundError('No address at this position');
    res.json(place);
  });

  return router;
}

/** Service-to-service: order-service geocodes delivery addresses through the same queue. */
export function internalGeocodingRoutes(geocoding: GeocodingService) {
  const router = Router();
  router.post('/geocoding/geocode', validateBody(addressSchema), async (req, res) => {
    res.json({ location: await geocoding.geocode(req.body) });
  });
  return router;
}
