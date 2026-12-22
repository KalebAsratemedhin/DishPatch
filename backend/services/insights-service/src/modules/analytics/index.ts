import type { Express } from 'express';
import { analyticsRoutes, opsAnalyticsRoutes } from './analytics.routes.js';
import type { Analytics } from './analytics.service.js';

export { createAnalytics, type Analytics } from './analytics.service.js';
export { importHistory } from './import.js';

/** Reports for restaurants and ops, from facts kept up to date by events. */
export function mountAnalyticsModule(app: Express, analytics: Analytics) {
  app.use('/analytics', analyticsRoutes(analytics));
  app.use('/ops/analytics', opsAnalyticsRoutes(analytics));
}
