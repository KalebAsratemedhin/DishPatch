import {
  ConnectRefusedError,
  type ChargeResult,
  type Checkout,
  type ConnectedAccount,
  type Payments,
  type SavedCard,
} from '../src/infra/payments.js';

type ChargeInput = Parameters<Payments['charge']>[0];

export interface FakePayments extends Payments {
  /** What the next charges answer; an Error means Stripe can't be reached. Default: success. */
  outcomes: (Omit<ChargeResult, 'intentId'> | Error)[];
  charges: ChargeInput[];
  checkouts: Map<string, Checkout>;
  removed: string[];
  /** Restaurants' own accounts by id; delete one to disconnect it. */
  accounts: Map<string, ConnectedAccount>;
  /** Our account can't connect restaurants. */
  connectOff: boolean;
  /** Someone finishes a payment page with this card. */
  complete(sessionId: string, last4: string): void;
  clear(): void;
}

/** An in-memory Stripe. */
export function createFakePayments(): FakePayments {
  let n = 0;
  const results = new Map<string, ChargeResult>();
  const open = (customerId: string, invoiceId: string | null) => {
    const id = `cs_${++n}`;
    const url = `https://stripe.test/${id}`;
    fake.checkouts.set(id, {
      id,
      state: 'open',
      url,
      customerId,
      createdAt: new Date(Date.UTC(2027, 0, 1) + n * 1000),
      invoiceId,
      paid: false,
      intentId: null,
      card: null,
    });
    return { id, url };
  };
  const card = (last4: string): SavedCard => ({
    paymentMethodId: `pm_${last4}`,
    brand: 'visa',
    last4,
    expMonth: 12,
    expYear: 2030,
  });

  const fake: FakePayments = {
    enabled: true,
    outcomes: [],
    charges: [],
    checkouts: new Map(),
    removed: [],
    accounts: new Map(),
    connectOff: false,
    clear() {
      fake.enabled = true;
      fake.outcomes.length = 0;
      fake.charges.length = 0;
      fake.checkouts.clear();
      fake.removed.length = 0;
      fake.accounts.clear();
      fake.connectOff = false;
      results.clear();
    },
    complete(sessionId, last4) {
      const checkout = fake.checkouts.get(sessionId)!;
      fake.checkouts.set(sessionId, {
        ...checkout,
        state: 'complete',
        url: null,
        card: card(last4),
        paid: checkout.invoiceId !== null,
        intentId: checkout.invoiceId ? `pi_${sessionId}` : null,
      });
    },
    createCustomer: async ({ organizationId }) => `cus_${organizationId}`,
    saveCard: async ({ customerId }) => open(customerId, null),
    payInvoice: async ({ customerId, invoiceId }) => open(customerId, invoiceId),
    async checkout(id) {
      const checkout = fake.checkouts.get(id);
      if (!checkout) throw new Error(`No such checkout: ${id}`);
      return checkout;
    },
    async expireCheckout(id) {
      const checkout = fake.checkouts.get(id)!;
      if (checkout.state !== 'open') throw new Error('Not open');
      fake.checkouts.set(id, { ...checkout, state: 'expired', url: null });
    },
    async charge(input) {
      fake.charges.push(input);
      const outcome = fake.outcomes.shift() ?? { status: 'succeeded' };
      if (outcome instanceof Error) throw outcome;
      const result = { ...outcome, intentId: `pi_${input.paymentId}` } as ChargeResult;
      results.set(result.intentId!, result);
      return result;
    },
    async chargeResult(intentId) {
      const result = results.get(intentId);
      if (!result) throw new Error(`No such payment: ${intentId}`);
      // Whatever was processing has gone through by now.
      return result.status === 'processing' ? { ...result, status: 'succeeded' } : result;
    },
    removeCard: async (id) => void fake.removed.push(id),
    async createAccount() {
      if (fake.connectOff) throw new ConnectRefusedError('Sign up for Connect');
      const id = `acct_${++n}`;
      fake.accounts.set(id, {
        ready: false,
        submitted: false,
        payoutsReady: false,
        needs: ['external_account'],
        problems: [],
      });
      return id;
    },
    dashboardUrl: 'https://stripe.test/dashboard',
    accountPage: async ({ accountId }) => `https://stripe.test/connect/${accountId}`,
    account: async (id) => fake.accounts.get(id) ?? null,
    readWebhook(body, signature) {
      if (signature !== 'good') throw new Error('Bad signature');
      return JSON.parse(body.toString());
    },
  };
  return fake;
}
