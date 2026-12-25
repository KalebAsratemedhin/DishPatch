import type { CheckoutRequest, CheckoutState, OrderPayments } from '../src/infra/payments.js';

/** A payment provider in memory. */
export interface FakeOrderPayments extends OrderPayments {
  /** Checkouts opened, by session id. */
  checkouts: Map<string, CheckoutRequest & CheckoutState>;
  /** Order ids refunded, in order. */
  refunds: string[];
  /** The last refund, as asked for. */
  lastRefund: Parameters<OrderPayments['refund']>[0] | null;
  /** The provider can't be reached. */
  down: boolean;
  /** The customer pays on the page. */
  pay(orderId: string): void;
  /** The page closes unpaid. */
  expire(orderId: string): void;
}

export function createFakeOrderPayments(): FakeOrderPayments {
  const checkouts: FakeOrderPayments['checkouts'] = new Map();
  const of = (orderId: string) => checkouts.get(`cs_${orderId}`)!;
  const fake: FakeOrderPayments = {
    enabled: true,
    checkouts,
    refunds: [],
    lastRefund: null,
    down: false,
    pay: (orderId) =>
      void Object.assign(of(orderId), { state: 'complete', paid: true, intentId: `pi_${orderId}` }),
    expire: (orderId) => void Object.assign(of(orderId), { state: 'expired' }),
    async createCheckout(request) {
      if (fake.down) throw new Error('unreachable');
      const id = `cs_${request.orderId}`;
      checkouts.set(id, { ...request, state: 'open', paid: false, intentId: null });
      return { id, url: `https://pay.test/${id}` };
    },
    async checkout(sessionId, accountId) {
      if (fake.down) throw new Error('unreachable');
      const checkout = checkouts.get(sessionId)!;
      if (checkout.accountId !== accountId) throw new Error('No such session on that account');
      return checkout;
    },
    async refund(input) {
      if (fake.down) throw new Error('unreachable');
      fake.refunds.push(input.orderId);
      fake.lastRefund = input;
    },
    readWebhook(body, signature) {
      if (signature !== 'good') throw new Error('bad signature');
      return JSON.parse(body.toString()) as { orderId: string } | null;
    },
  };
  return fake;
}
