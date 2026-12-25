import { AppError, NotFoundError } from '@dishpatch/common';
import { Router } from 'express';
import type { OrdersDeps } from './deps.js';
import type { OrdersService } from './orders.service.js';

/** The webhook's path: its body is kept unparsed, as Stripe signed it. */
export const STRIPE_WEBHOOK_PATH = '/public/webhooks/stripe';

/** Customers paying for orders online; no sign-in (guests order too). */
export function paymentRoutes(
  orders: OrdersService,
  { payments, logger }: Pick<OrdersDeps, 'payments' | 'logger'>,
) {
  const router = Router();

  /** Where customers land after the payment page: the token is the permission. */
  router.get('/public/payments/:token', async (req, res) => {
    res.set('cache-control', 'no-store').json(await orders.payment(String(req.params.token)));
  });

  /** Stripe's signature is the permission. */
  router.post(STRIPE_WEBHOOK_PATH, async (req, res) => {
    if (!payments.enabled) throw new NotFoundError();
    const signature = req.get('stripe-signature');
    if (!signature || !req.rawBody) throw new AppError(400, 'BAD_SIGNATURE', 'Not signed');
    let notice: { orderId: string } | null;
    try {
      notice = payments.readWebhook(req.rawBody, signature);
    } catch (err) {
      logger.warn({ err }, 'Webhook refused');
      throw new AppError(400, 'BAD_SIGNATURE', 'The signature does not match');
    }
    if (notice) await orders.checkPayment(notice.orderId);
    res.status(204).end();
  });

  return router;
}
