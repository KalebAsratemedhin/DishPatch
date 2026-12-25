import type { PaymentCard } from '@dishpatch/contracts';
import Stripe from 'stripe';

export interface SavedCard extends PaymentCard {
  paymentMethodId: string;
}

export type ChargeResult =
  | { status: 'succeeded'; intentId: string }
  /** The outcome comes later (webhook). */
  | { status: 'processing'; intentId: string }
  | { status: 'failed'; intentId: string | null; reason: string };

export interface Checkout {
  id: string;
  state: 'open' | 'complete' | 'expired';
  url: string | null;
  customerId: string | null;
  createdAt: Date;
  /** The invoice it pays; null when it only saves a card. */
  invoiceId: string | null;
  paid: boolean;
  intentId: string | null;
  card: SavedCard | null;
}

/** What a webhook is about; the details are fetched again rather than taken from it. */
export type PaymentNotice =
  | { kind: 'checkout'; sessionId: string }
  | { kind: 'payment'; paymentId: string; intentId: string };

/**
 * The payment provider. Methods throw when it can't be reached or is misconfigured (nothing is
 * known then, so the same call can be repeated); a declined card is a result.
 */
export interface Payments {
  enabled: boolean;
  createCustomer(input: { organizationId: string; name: string; email?: string }): Promise<string>;
  /** A page that saves a card for later charges. */
  saveCard(input: { customerId: string; returnUrl: string }): Promise<{ id: string; url: string }>;
  /** A page that pays an invoice now (with bank confirmation if needed) and saves the card. */
  payInvoice(input: {
    customerId: string;
    invoiceId: string;
    label: string;
    amountMinor: number;
    currency: string;
    returnUrl: string;
  }): Promise<{ id: string; url: string }>;
  checkout(sessionId: string): Promise<Checkout>;
  expireCheckout(sessionId: string): Promise<void>;
  /** Charges a saved card without the customer there. `paymentId` makes repeats safe. */
  charge(input: {
    paymentId: string;
    customerId: string;
    paymentMethodId: string;
    label: string;
    amountMinor: number;
    currency: string;
  }): Promise<ChargeResult>;
  chargeResult(intentId: string): Promise<ChargeResult>;
  removeCard(paymentMethodId: string): Promise<void>;
  /** A Stripe account of the restaurant's own, connected to ours. Throws ConnectRefusedError. */
  createAccount(input: { organizationId: string; name: string; email?: string }): Promise<string>;
  /** A page where the restaurant signs in to Stripe or fills in its details. */
  accountPage(input: { accountId: string; returnUrl: string }): Promise<string>;
  /** Null: the account is gone or no longer connected to ours. */
  account(accountId: string): Promise<ConnectedAccount | null>;
  /** Where a restaurant signs in to Stripe. */
  dashboardUrl: string;
  /** Checks the signature (throws on a bad one). Null: not something we act on. */
  readWebhook(body: Buffer, signature: string): PaymentNotice | null;
}

/** A restaurant's own account, as Stripe sees it. */
export interface ConnectedAccount {
  /** It can take payments. */
  ready: boolean;
  /** The restaurant went through Stripe's form. */
  submitted: boolean;
  /** Stripe pays out to its bank. */
  payoutsReady: boolean;
  /** Details Stripe is waiting for. */
  needs: string[];
  problems: string[];
}

/** Our own Stripe account isn't set up to connect restaurants (Stripe Connect). */
export class ConnectRefusedError extends Error {}

/** Stripe adds the session id where this stands. */
export const CHECKOUT_ID_PLACEHOLDER = '{CHECKOUT_SESSION_ID}';

export function createStripePayments(options: {
  secretKey: string;
  webhookSecret?: string;
  /** Another server that speaks Stripe's API (tests). */
  server?: { host: string; port: number; protocol: 'http' };
}): Payments {
  const stripe = new Stripe(options.secretKey, {
    maxNetworkRetries: 2,
    timeout: 30_000,
    appInfo: { name: 'Dishpatch' },
    ...options.server,
  });

  const cardOf = (method: string | Stripe.PaymentMethod | null | undefined): SavedCard | null =>
    method && typeof method !== 'string' && method.card
      ? {
          paymentMethodId: method.id,
          brand: method.card.brand,
          last4: method.card.last4,
          expMonth: method.card.exp_month,
          expYear: method.card.exp_year,
        }
      : null;

  const resultOf = (intent: Stripe.PaymentIntent): ChargeResult => {
    if (intent.status === 'succeeded') return { status: 'succeeded', intentId: intent.id };
    if (intent.status === 'processing') return { status: 'processing', intentId: intent.id };
    return {
      status: 'failed',
      intentId: intent.id,
      reason: intent.last_payment_error?.message ?? 'The card needs your confirmation',
    };
  };

  const link = (session: Stripe.Checkout.Session) => {
    if (!session.url) throw new Error('Stripe returned a checkout without a page');
    return { id: session.id, url: session.url };
  };

  return {
    enabled: true,
    dashboardUrl: `https://dashboard.stripe.com${/^(sk|rk)_test_/.test(options.secretKey) ? '/test' : ''}`,

    async createCustomer({ organizationId, name, email }) {
      const customer = await stripe.customers.create(
        { name, email, metadata: { organizationId } },
        { idempotencyKey: `dishpatch-customer-${organizationId}` },
      );
      return customer.id;
    },

    async saveCard({ customerId, returnUrl }) {
      return link(
        await stripe.checkout.sessions.create({
          mode: 'setup',
          customer: customerId,
          currency: 'usd',
          allowed_payment_method_types: ['card'],
          success_url: returnUrl,
          cancel_url: returnUrl.split('?')[0],
        }),
      );
    },

    async payInvoice({ customerId, invoiceId, label, amountMinor, currency, returnUrl }) {
      return link(
        await stripe.checkout.sessions.create({
          mode: 'payment',
          customer: customerId,
          allowed_payment_method_types: ['card'],
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: currency.toLowerCase(),
                unit_amount: amountMinor,
                product_data: { name: label },
              },
            },
          ],
          payment_intent_data: {
            setup_future_usage: 'off_session',
            description: label,
            metadata: { invoiceId },
          },
          metadata: { invoiceId },
          success_url: returnUrl,
          cancel_url: returnUrl.split('?')[0],
        }),
      );
    },

    async checkout(sessionId) {
      const session = await stripe.checkout.sessions.retrieve(sessionId, {
        expand: ['setup_intent.payment_method', 'payment_intent.payment_method'],
      });
      const setup = typeof session.setup_intent === 'object' ? session.setup_intent : null;
      const payment = typeof session.payment_intent === 'object' ? session.payment_intent : null;
      return {
        id: session.id,
        state:
          session.status === 'complete'
            ? 'complete'
            : session.status === 'open'
              ? 'open'
              : 'expired',
        url: session.url,
        customerId:
          typeof session.customer === 'string' ? session.customer : (session.customer?.id ?? null),
        createdAt: new Date(session.created * 1000),
        invoiceId: session.metadata?.invoiceId ?? null,
        paid: session.payment_status === 'paid',
        intentId: payment?.id ?? null,
        card: cardOf(setup?.payment_method ?? payment?.payment_method),
      };
    },

    async expireCheckout(sessionId) {
      await stripe.checkout.sessions.expire(sessionId);
    },

    async charge({ paymentId, customerId, paymentMethodId, label, amountMinor, currency }) {
      try {
        return resultOf(
          await stripe.paymentIntents.create(
            {
              amount: amountMinor,
              currency: currency.toLowerCase(),
              customer: customerId,
              payment_method: paymentMethodId,
              allowed_payment_method_types: ['card'],
              off_session: true,
              confirm: true,
              description: label,
              metadata: { paymentId },
            },
            { idempotencyKey: `dishpatch-payment-${paymentId}` },
          ),
        );
      } catch (err) {
        // Declined, needs confirmation, or the card is no longer usable. Anything else (network,
        // Stripe down, a bad key or request) says nothing about the card: thrown, and tried again.
        const declined = err instanceof Stripe.errors.StripeCardError;
        const unusable =
          err instanceof Stripe.errors.StripeInvalidRequestError &&
          /payment.?method/i.test(`${err.param} ${err.code} ${err.message}`);
        if (declined || unusable) {
          return {
            status: 'failed',
            intentId: err.payment_intent?.id ?? null,
            reason:
              err.code === 'authentication_required'
                ? 'The bank asks you to confirm this payment'
                : declined
                  ? err.message
                  : 'The saved card can’t be charged',
          };
        }
        throw err;
      }
    },

    async chargeResult(intentId) {
      return resultOf(await stripe.paymentIntents.retrieve(intentId));
    },

    async removeCard(paymentMethodId) {
      await stripe.paymentMethods.detach(paymentMethodId);
    },

    async createAccount({ organizationId, name, email }) {
      try {
        // Their own full account: they pay Stripe's fees and handle disputes.
        const account = await stripe.accounts.create({
          type: 'standard',
          email,
          business_profile: { name },
          metadata: { organizationId },
        });
        return account.id;
      } catch (err) {
        if (err instanceof Stripe.errors.StripeInvalidRequestError) {
          throw new ConnectRefusedError(err.message, { cause: err });
        }
        throw err;
      }
    },

    async accountPage({ accountId, returnUrl }) {
      const page = await stripe.accountLinks.create({
        account: accountId,
        type: 'account_onboarding',
        return_url: returnUrl,
        refresh_url: returnUrl,
      });
      return page.url;
    },

    async account(accountId) {
      try {
        const account = await stripe.accounts.retrieve(accountId);
        const { currently_due, past_due, errors } = account.requirements ?? {};
        return {
          ready: account.charges_enabled,
          submitted: account.details_submitted,
          payoutsReady: account.payouts_enabled,
          needs: [...new Set([...(past_due ?? []), ...(currently_due ?? [])])],
          problems: [...new Set((errors ?? []).map((e) => e.reason))],
        };
      } catch (err) {
        if (
          err instanceof Stripe.errors.StripeError &&
          (err.code === 'account_invalid' || err.code === 'resource_missing')
        ) {
          return null;
        }
        throw err;
      }
    },

    readWebhook(body, signature) {
      if (!options.webhookSecret) throw new Error('STRIPE_WEBHOOK_SECRET is not set');
      const event = stripe.webhooks.constructEvent(body, signature, options.webhookSecret);
      // Customers paying a restaurant on its own account: order-service's business.
      if (event.account) return null;
      switch (event.type) {
        case 'checkout.session.completed':
          return { kind: 'checkout', sessionId: event.data.object.id };
        case 'payment_intent.succeeded':
        case 'payment_intent.payment_failed': {
          // Checkout's own payments carry no paymentId: their session reports them.
          const { id, metadata } = event.data.object;
          return metadata.paymentId
            ? { kind: 'payment', paymentId: metadata.paymentId, intentId: id }
            : null;
        }
        default:
          return null;
      }
    },
  };
}

/** Without STRIPE_SECRET_KEY: invoices are issued, but nothing is charged. */
export function createDisabledPayments(): Payments {
  const off = async (): Promise<never> => {
    throw new Error('Payments are not set up');
  };
  return {
    enabled: false,
    createCustomer: off,
    saveCard: off,
    payInvoice: off,
    checkout: off,
    expireCheckout: off,
    charge: off,
    chargeResult: off,
    removeCard: off,
    createAccount: off,
    accountPage: off,
    account: off,
    dashboardUrl: '',
    readWebhook: () => null,
  };
}
