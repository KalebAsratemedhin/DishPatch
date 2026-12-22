import type { Express } from 'express';
import type { Payments } from '../../infra/payments.js';
import { billingRoutes, internalBillingRoutes, stripeWebhookRoutes } from './billing.routes.js';
import type { Billing } from './billing.service.js';

export { STRIPE_WEBHOOK_PATH } from './billing.routes.js';
export { createBilling, type Billing } from './billing.service.js';
export type { BillingDeps, EntitlementsCache, OrganizationInfo } from './deps.js';

/** Plans and what they allow, the usage ledger, invoices and payments. */
export function mountBillingModule(app: Express, billing: Billing, payments: Payments) {
  app.use(stripeWebhookRoutes(billing, payments));
  app.use('/billing', billingRoutes(billing));
  app.use('/internal', internalBillingRoutes(billing));
}
