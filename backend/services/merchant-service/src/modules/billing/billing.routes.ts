import {
  AppError,
  idParam,
  NotFoundError,
  parseQuery,
  requireOrgRole,
  validateBody,
} from '@dishpatch/common';
import { analyticsPageQuery, changePlanBody, confirmCheckoutBody } from '@dishpatch/contracts';
import { Router } from 'express';
import type { Payments } from '../../infra/payments.js';
import type { Billing } from './billing.service.js';

/** For owners. Mounted under /billing. */
export function billingRoutes(billing: Billing) {
  const router = Router();
  const invoiceId = (value: unknown) => idParam(value, 'Invoice not found');

  router.use((_req, res, next) => {
    res.set('cache-control', 'no-store');
    next();
  });

  router.get('/', async (req, res) => {
    res.json(await billing.overview(requireOrgRole(req, 'org_owner')));
  });
  router.put('/plan', validateBody(changePlanBody), async (req, res) => {
    res.json(await billing.changePlan(requireOrgRole(req, 'org_owner'), req.body.plan));
  });

  router.post('/card', async (req, res) => {
    res.json(await billing.saveCardPage(requireOrgRole(req, 'org_owner')));
  });
  router.delete('/card', async (req, res) => {
    res.json(await billing.removeCard(requireOrgRole(req, 'org_owner')));
  });
  router.post('/checkout/confirm', validateBody(confirmCheckoutBody), async (req, res) => {
    const tenant = requireOrgRole(req, 'org_owner');
    res.json(await billing.confirmCheckout(tenant, req.body.sessionId));
  });

  /** The restaurant's own Stripe account, for its customers' payments. */
  router.get('/account', async (req, res) => {
    res.json(await billing.account(requireOrgRole(req, 'org_owner')));
  });
  router.post('/account/connect', async (req, res) => {
    res.json(await billing.connectAccount(requireOrgRole(req, 'org_owner')));
  });

  router.get('/invoices', async (req, res) => {
    res.json(await billing.invoices(requireOrgRole(req, 'org_owner')));
  });
  router.get('/invoices/:id', async (req, res) => {
    const tenant = requireOrgRole(req, 'org_owner');
    res.json(await billing.invoice(tenant, invoiceId(req.params.id)));
  });
  router.get('/invoices/:id/pdf', async (req, res) => {
    const tenant = requireOrgRole(req, 'org_owner');
    const { filename, pdf } = await billing.invoicePdf(tenant, invoiceId(req.params.id));
    res.type('application/pdf').attachment(filename).send(pdf);
  });
  router.post('/invoices/:id/pay', async (req, res) => {
    const tenant = requireOrgRole(req, 'org_owner');
    res.json(await billing.payPage(tenant, invoiceId(req.params.id)));
  });
  return router;
}

/** Called by the gateway and other services. Mounted under /internal. */
export function internalBillingRoutes(billing: Billing) {
  const router = Router();
  router.get('/entitlements/:organizationId', async (req, res) => {
    res.json(await billing.entitlements(idParam(req.params.organizationId)));
  });
  /** The usage ledger, page by page, for insights-service's one-time import. */
  router.get('/analytics/usage', async (req, res) => {
    res.json(await billing.usagePage(parseQuery(analyticsPageQuery, req.query)));
  });
  return router;
}

/** The webhook's path: its body is kept unparsed, as Stripe signed it. */
export const STRIPE_WEBHOOK_PATH = '/public/webhooks/stripe';

/** Public: Stripe's signature is the permission. */
export function stripeWebhookRoutes(billing: Billing, payments: Payments) {
  const router = Router();
  router.post(STRIPE_WEBHOOK_PATH, async (req, res) => {
    if (!payments.enabled) throw new NotFoundError();
    const signature = req.get('stripe-signature');
    if (!signature || !req.rawBody) throw new AppError(400, 'BAD_SIGNATURE', 'Not signed');
    await billing.onWebhook(req.rawBody, signature);
    res.status(204).end();
  });
  return router;
}
