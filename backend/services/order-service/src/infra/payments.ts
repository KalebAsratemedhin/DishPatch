import Stripe from 'stripe';

export interface CheckoutRequest {
  orderId: string;
  /** Lines as the customer ordered them; they add up to the order's total. */
  lines: { name: string; quantity: number; unitPriceMinor: number }[];
  currency: string;
  /** The restaurant's Stripe account, which gets the money. Null: ours. */
  accountId: string | null;
  /** What we keep of it. */
  platformFeeMinor: number;
  /** E.g. "Pasta Place order #12", on the receipt. */
  label: string;
  email: string | null;
  paidUrl: string;
  cancelUrl: string;
  expiresAt: Date;
}

export interface CheckoutState {
  state: 'open' | 'complete' | 'expired';
  paid: boolean;
  intentId: string | null;
}

/**
 * The provider customers pay on. Methods throw when it can't be reached or refuses the request;
 * repeating a call for the same order is safe.
 */
export interface OrderPayments {
  enabled: boolean;
  /** A page that takes the payment. */
  createCheckout(request: CheckoutRequest): Promise<{ id: string; url: string }>;
  checkout(sessionId: string, accountId: string | null): Promise<CheckoutState>;
  /** Gives all the money back, our part included. */
  refund(input: {
    orderId: string;
    intentId: string;
    accountId: string | null;
    platformFeeMinor: number;
  }): Promise<void>;
  /** Checks the signature (throws on a bad one). The order it is about, or null. */
  readWebhook(body: Buffer, signature: string): { orderId: string } | null;
}

export function createStripeOrderPayments(options: {
  secretKey: string;
  webhookSecret?: string;
  /** Another server that speaks Stripe's API (tests). */
  server?: { host: string; port: number; protocol: 'http' };
}): OrderPayments {
  const stripe = new Stripe(options.secretKey, {
    maxNetworkRetries: 2,
    timeout: 20_000,
    appInfo: { name: 'Dishpatch' },
    ...options.server,
  });

  /** Acts on the restaurant's account. */
  const on = (accountId: string | null) => (accountId ? { stripeAccount: accountId } : {});

  return {
    enabled: true,

    async createCheckout(request) {
      const { orderId, label } = request;
      const session = await stripe.checkout.sessions.create(
        {
          mode: 'payment',
          allowed_payment_method_types: ['card'],
          line_items: request.lines.map((line) => ({
            quantity: line.quantity,
            price_data: {
              currency: request.currency.toLowerCase(),
              unit_amount: line.unitPriceMinor,
              product_data: { name: line.name },
            },
          })),
          ...(request.email ? { customer_email: request.email } : {}),
          payment_intent_data: {
            description: label,
            metadata: { orderId },
            // Stripe moves this to our account and leaves the rest on the restaurant's.
            ...(request.accountId && request.platformFeeMinor > 0
              ? { application_fee_amount: request.platformFeeMinor }
              : {}),
          },
          metadata: { orderId },
          success_url: request.paidUrl,
          cancel_url: request.cancelUrl,
          expires_at: Math.floor(request.expiresAt.getTime() / 1000),
        },
        { idempotencyKey: `dishpatch-order-${orderId}`, ...on(request.accountId) },
      );
      if (!session.url) throw new Error('Stripe returned a checkout without a page');
      return { id: session.id, url: session.url };
    },

    async checkout(sessionId, accountId) {
      const session = await stripe.checkout.sessions.retrieve(sessionId, {}, on(accountId));
      const intent = session.payment_intent;
      return {
        // Anything unknown counts as open: only a page that surely closed ends an order.
        state:
          session.status === 'complete'
            ? 'complete'
            : session.status === 'expired'
              ? 'expired'
              : 'open',
        paid: session.payment_status === 'paid',
        intentId: typeof intent === 'string' ? intent : (intent?.id ?? null),
      };
    },

    async refund({ orderId, intentId, accountId, platformFeeMinor }) {
      try {
        const refund = await stripe.refunds.create(
          {
            payment_intent: intentId,
            metadata: { orderId },
            ...(accountId && platformFeeMinor > 0 ? { refund_application_fee: true } : {}),
          },
          { idempotencyKey: `dishpatch-refund-${orderId}`, ...on(accountId) },
        );
        if (refund.status === 'failed' || refund.status === 'canceled') {
          throw new Error(`Stripe refund ${refund.id} ${refund.status}`);
        }
      } catch (err) {
        // Done before, but the answer got lost.
        if (err instanceof Stripe.errors.StripeError && err.code === 'charge_already_refunded') {
          return;
        }
        throw err;
      }
    },

    readWebhook(body, signature) {
      if (!options.webhookSecret) throw new Error('STRIPE_WEBHOOK_SECRET is not set');
      const event = stripe.webhooks.constructEvent(body, signature, options.webhookSecret);
      if (
        event.type !== 'checkout.session.completed' &&
        event.type !== 'checkout.session.expired'
      ) {
        return null;
      }
      // Restaurants' invoices (merchant-service) use the same Stripe account: no order id.
      const orderId = event.data.object.metadata?.orderId;
      return orderId ? { orderId } : null;
    },
  };
}

/** Without STRIPE_SECRET_KEY: customers pay the restaurant directly. */
export function createDisabledOrderPayments(): OrderPayments {
  const off = async (): Promise<never> => {
    throw new Error('Online payment is not set up');
  };
  return {
    enabled: false,
    createCheckout: off,
    checkout: off,
    refund: off,
    readWebhook: () => null,
  };
}
