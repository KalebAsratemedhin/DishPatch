import type { Express } from 'express';
import {
  notificationsRoutes,
  opsNotificationsRoutes,
  webhookRoutes,
} from './notifications.routes.js';
import type { Notifications } from './notifications.service.js';

export type { NotificationsDeps } from './deps.js';
export { createNotifications, type Notifications } from './notifications.service.js';

/** Customer emails about their orders, and in-app notifications for restaurants and ops. */
export function mountNotificationsModule(app: Express, notifications: Notifications) {
  app.use('/public/webhooks', webhookRoutes(notifications));
  app.use('/notifications', notificationsRoutes(notifications));
  app.use('/ops/notifications', opsNotificationsRoutes(notifications));
}
