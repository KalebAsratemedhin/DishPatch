import { idParam, parseQuery, requireCustomer, validateBody } from '@dishpatch/common';
import { restaurantRatingsQuery, restaurantReviewsQuery, reviewBody } from '@dishpatch/contracts';
import { Router } from 'express';
import type { ReviewsService } from './reviews.service.js';

/** Signed-in customers review their own orders. */
export function customerReviewRoutes(reviews: ReviewsService) {
  const router = Router();
  router.put('/customer/orders/:id/review', validateBody(reviewBody), async (req, res) => {
    const actor = requireCustomer(req);
    res.json(
      await reviews.review(
        { customerId: actor.customerId, name: actor.name },
        idParam(req.params.id, 'Order not found'),
        req.body,
      ),
    );
  });
  return router;
}

/** Ratings and reviews anyone can read. Mounted under /public. */
export function publicReviewRoutes(reviews: ReviewsService) {
  const router = Router();
  router.get('/restaurants/:id/reviews', async (req, res) => {
    res.set('cache-control', 'public, max-age=60');
    res.json(
      await reviews.forRestaurant(
        idParam(req.params.id, 'Restaurant not found'),
        parseQuery(restaurantReviewsQuery, req.query),
      ),
    );
  });
  router.get('/ratings', async (req, res) => {
    res.set('cache-control', 'public, max-age=60');
    res.json(await reviews.ratings(parseQuery(restaurantRatingsQuery, req.query).ids));
  });
  return router;
}
