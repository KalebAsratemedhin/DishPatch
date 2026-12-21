import type { Express } from 'express';
import { customerReviewRoutes, publicReviewRoutes } from './reviews.routes.js';
import { createReviewsService, type ReviewsDeps } from './reviews.service.js';

export { createReviewsService, type ReviewsService } from './reviews.service.js';

/** Restaurant and dish ratings, and written reviews, from customers' received orders. */
export function mountReviewsModule(app: Express, deps: ReviewsDeps) {
  const reviews = createReviewsService(deps);
  app.use(customerReviewRoutes(reviews));
  app.use('/public', publicReviewRoutes(reviews));
  return reviews;
}
