import { NotFoundError, parseQuery, requireUser, validateBody } from '@dishpatch/common';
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

/** Service-to-service: order-service geocodes delivery addresses through the same queue. */
export function internalGeocodingRoutes(geocoding: GeocodingService) {
  const router = Router();
  router.post('/geocoding/geocode', validateBody(addressSchema), async (req, res) => {
    res.json({ location: await geocoding.geocode(req.body) });
  });
  return router;
}
