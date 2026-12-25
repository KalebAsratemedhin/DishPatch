import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import Stripe from 'stripe';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { createStripeOrderPayments } from '../src/infra/payments.js';
import { deliveryFeeFor } from '@dishpatch/contracts';
import {
  anonymous,
  asCustomer,
  asMember,
  ELSEWHERE,
  outboxTypes,
  PIZZA,
  resetDatabase,
  SALAD,
  setup,
  SOHO,
} from './helpers.js';

const databaseUrl = inject('databaseUrl');
const MINUTE = 60_000;

describe.skipIf(!databaseUrl)('paying online (database)', () => {
  const ctx = setup(databaseUrl ?? undefined);
  const api = () => request(ctx.app);
  const owner = asMember('org_owner');
  const cara = asCustomer();

  beforeEach(async () => {
    await resetDatabase(ctx.db);
    ctx.clock.now = null;
    ctx.payments.enabled = true;
    ctx.payments.down = false;
    ctx.payments.checkouts.clear();
    ctx.payments.refunds.length = 0;
  });
  afterAll(() => ctx.db.$disconnect());

  const submit = (key?: string, payOnline = true) =>
    api()
      .post(`/public/branches/${SOHO}/orders`)
      .set({ ...cara, ...(key ? { 'idempotency-key': key } : {}) })
      .send({
        payOnline,
        fulfillment: 'pickup',
        customer: { name: 'Cara', email: 'cara@example.com' },
        items: [
          { itemId: PIZZA, quantity: 2 },
          { itemId: SALAD, quantity: 1 },
        ],
      });
  async function unpaid() {
    const { body } = await submit().expect(201);
    const row = await ctx.db.order.findUniqueOrThrow({ where: { id: body.id as string } });
    return { id: row.id, token: row.paymentToken!, url: body.paymentUrl as string };
  }
  const page = async (token: string) =>
    (await api().get(`/public/payments/${token}`).set(anonymous).expect(200)).body;
  const board = async () => (await api().get('/orders').set(owner).expect(200)).body.orders;
  const move = (id: string, to: string) =>
    api().post(`/orders/${id}/transitions`).set(owner).send({ to });
  /** Runs the sweep `minutes` from now. */
  const sweepIn = async (minutes: number) => {
    ctx.clock.now = new Date(Date.now() + minutes * MINUTE);
    await ctx.orders.sweepPayments();
  };

  it('keeps an order from the restaurant until it is paid', async () => {
    const { id, token, url } = await unpaid();
    expect(url).toBe(`https://pay.test/cs_${id}`);
    const checkout = ctx.payments.checkouts.get(`cs_${id}`)!;
    expect(checkout.lines).toEqual([
      { name: 'Margherita', quantity: 2, unitPriceMinor: 1000 },
      { name: 'Salad', quantity: 1, unitPriceMinor: 700 },
    ]);
    expect(checkout.paidUrl).toBe(`http://shop.test/pay/${token}`);

    // Invisible to the restaurant, to other services and to the accept timeout.
    expect(await board()).toEqual([]);
    await api().get(`/orders/${id}`).set(owner).expect(404);
    await move(id, 'accepted').expect(404);
    expect(await outboxTypes(ctx.db)).toEqual([]);
    const facts = await api().get('/internal/analytics/orders?limit=5').set(anonymous).expect(200);
    expect(facts.body.rows).toEqual([]);
    ctx.clock.now = new Date(Date.now() + 20 * MINUTE);
    expect(await ctx.orders.expireUnaccepted()).toBe(0);
    // The customer can go back and pay.
    expect(await page(token)).toMatchObject({ status: 'pending', paymentUrl: url });
    const mine = await api().get('/customer/orders').set(cara).expect(200);
    expect(mine.body.orders[0]).toMatchObject({ paymentStatus: 'pending', paymentToken: token });

    ctx.payments.pay(id);
    expect(await page(token)).toMatchObject({ status: 'paid', paymentUrl: null });
    // Its clock starts when the restaurant gets it.
    const [order] = await board();
    expect(order).toMatchObject({ id, status: 'received', paymentStatus: 'paid' });
    expect(order.createdAt).toBe(ctx.clock.now.toISOString());
    expect(new Date(order.acceptBy).getTime()).toBe(ctx.clock.now.getTime() + 5 * MINUTE);
    // Once, however often it is reported.
    await page(token);
    await ctx.orders.checkPayment(id);
    expect(await outboxTypes(ctx.db)).toEqual(['order.created']);
  });

  it('hears about payments from the webhook, or by asking', async () => {
    const first = await unpaid();
    ctx.payments.pay(first.id);
    const hook = (signature?: string) =>
      api()
        .post('/public/webhooks/stripe')
        .set({ ...anonymous, ...(signature ? { 'stripe-signature': signature } : {}) })
        .send({ orderId: first.id });
    await hook().expect(400);
    await hook('forged').expect(400);
    expect(await board()).toEqual([]);
    await hook('good').expect(204);
    expect(await board()).toHaveLength(1);

    // No webhook, and the customer closed the tab.
    const second = await unpaid();
    ctx.payments.pay(second.id);
    await sweepIn(2);
    expect(await board()).toHaveLength(2);
  });

  it('accepts a paid order at once when the branch does so', async () => {
    await api()
      .put(`/branches/${SOHO}/order-settings`)
      .set(owner)
      .send({ autoAccept: true, acceptTimeoutMinutes: 5 })
      .expect(200);
    const { id, token } = await unpaid();
    expect(await outboxTypes(ctx.db)).toEqual([]);
    ctx.payments.pay(id);
    expect(await page(token)).toMatchObject({ status: 'paid', orderStatus: 'accepted' });
    expect(await outboxTypes(ctx.db)).toContain('order.accepted');
  });

  it('drops orders nobody paid for, without telling the restaurant', async () => {
    const { id, token } = await unpaid();
    await sweepIn(2);
    expect(await page(token)).toMatchObject({ status: 'pending' });
    ctx.payments.expire(id);
    await sweepIn(40);
    expect(await page(token)).toMatchObject({ status: 'expired', orderStatus: 'cancelled' });
    expect(await board()).toEqual([]);
    expect((await api().get('/customer/orders').set(cara)).body.orders).toEqual([]);
    expect(await outboxTypes(ctx.db)).toEqual([]);
    expect(ctx.payments.refunds).toEqual([]);
  });

  it('refunds paid orders that are rejected, cancelled or not accepted in time', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      const { id } = await unpaid();
      ctx.payments.pay(id);
      await ctx.orders.checkPayment(id);
      ids.push(id);
    }
    const [rejected, cancelled, ignored, kept] = ids as [string, string, string, string];
    await move(kept, 'accepted').expect(200);
    const answer = await move(rejected, 'rejected').expect(200);
    expect(answer.body.paymentStatus).toBe('refunding');
    await move(cancelled, 'accepted').expect(200);
    await move(cancelled, 'cancelled').expect(200);

    // The provider is down: tried again later.
    ctx.payments.down = true;
    await sweepIn(1);
    expect(ctx.payments.refunds).toEqual([]);
    ctx.payments.down = false;
    await sweepIn(3);
    expect([...ctx.payments.refunds].sort()).toEqual([rejected, cancelled].sort());

    ctx.clock.now = new Date(Date.now() + 10 * MINUTE);
    expect(await ctx.orders.expireUnaccepted()).toBe(1);
    await ctx.orders.sweepPayments();
    await sweepIn(20);
    // Each once; the accepted one not at all.
    expect([...ctx.payments.refunds].sort()).toEqual([rejected, cancelled, ignored].sort());
    const statuses = Object.fromEntries(
      (await board()).map((o: { id: string; paymentStatus: string }) => [o.id, o.paymentStatus]),
    );
    expect(statuses).toEqual({
      [rejected]: 'refunded',
      [cancelled]: 'refunded',
      [ignored]: 'refunded',
      [kept]: 'paid',
    });
  });

  it('splits the payment: delivery by distance to us, the food to the restaurant', async () => {
    const pin = { lat: 51.5136, lng: -0.1165 }; // 1.4 km away, about 1.9 by road
    const quote = (body: object) =>
      api().post(`/public/branches/${SOHO}/delivery-quote`).set(anonymous).send(body);
    const { body: price } = await quote({ location: pin }).expect(200);
    expect(price).toEqual({ distanceKm: 1.87, feeMinor: 199 + 2 * 75 });
    const address = { line1: '1 Strand', city: 'London', country: 'UK' };
    expect((await quote({ address }).expect(200)).body.feeMinor).toBe(199 + 75);
    await quote({}).expect(400);
    const far = await quote({ location: { lat: 51.6, lng: -0.1165 } }).expect(422);
    expect(far.body.error.code).toBe('OUT_OF_DELIVERY_AREA');

    const order = (extra: object, branch = SOHO) =>
      api()
        .post(`/public/branches/${branch}/orders`)
        .set(cara)
        .send({
          payOnline: true,
          fulfillment: 'delivery',
          deliveryAddress: { ...address, location: pin },
          customer: { name: 'Cara', email: 'cara@example.com' },
          items: [{ itemId: PIZZA, quantity: 2 }],
          ...extra,
        });
    const changed = await order({ deliveryFeeMinor: 100 }).expect(409);
    expect(changed.body.error.code).toBe('DELIVERY_FEE_CHANGED');
    const { body } = await order({ deliveryFeeMinor: price.feeMinor }).expect(201);
    expect(body.totalMinor).toBe(2349);
    const checkout = ctx.payments.checkouts.get(`cs_${body.id}`)!;
    expect(checkout).toMatchObject({ accountId: 'acct_pasta', platformFeeMinor: 349 });
    expect(checkout.lines.at(-1)).toEqual({ name: 'Delivery', quantity: 1, unitPriceMinor: 349 });
    expect(checkout.lines.reduce((sum, l) => sum + l.quantity * l.unitPriceMinor, 0)).toBe(2349);

    ctx.payments.pay(body.id);
    await ctx.orders.checkPayment(body.id);
    const [paid] = await board();
    expect(paid).toMatchObject({ subtotalMinor: 2000, deliveryFeeMinor: 349, totalMinor: 2349 });
    // The restaurant's sales leave the delivery fee out.
    const facts = await api().get('/internal/analytics/orders?limit=5').set(anonymous).expect(200);
    expect(facts.body.rows[0].totalMinor).toBe(2000);
    await move(body.id, 'rejected').expect(200);
    await sweepIn(1);
    expect(ctx.payments.lastRefund).toEqual({
      orderId: body.id,
      intentId: `pi_${body.id}`,
      accountId: 'acct_pasta',
      platformFeeMinor: 349,
    });

    // Paid to the restaurant directly: there is no fee to pass on.
    const direct = await order({ payOnline: false }).expect(201);
    expect(direct.body.totalMinor).toBe(2000);
    // A restaurant without a Stripe account can't be paid online.
    const options = await api()
      .get(`/public/branches/${ELSEWHERE}/payment-options`)
      .set(anonymous)
      .expect(200);
    expect(options.body).toEqual({ online: false });
    await order({}, ELSEWHERE).expect(409);
  });

  it('charges started kilometres by road on top of the base', () => {
    expect([0.4, 1, 1.01, 5].map(deliveryFeeFor)).toEqual([274, 349, 349, 724]);
  });

  it('retries with the same key without a second order or page', async () => {
    ctx.payments.down = true;
    const failed = await submit('try-1').expect(503);
    expect(failed.body.error.code).toBe('PAYMENT_UNAVAILABLE');
    ctx.payments.down = false;
    const first = await submit('try-1').expect(200);
    const again = await submit('try-1').expect(200);
    expect(again.body).toEqual(first.body);
    expect(await ctx.db.order.count()).toBe(1);
    expect(ctx.payments.checkouts.size).toBe(1);

    // Never got a page: lapses by itself.
    ctx.payments.down = true;
    await submit('try-2').expect(503);
    await sweepIn(12);
    ctx.payments.down = false;
    const late = await submit('try-2').expect(409);
    expect(late.body.error.code).toBe('PAYMENT_EXPIRED');
  });

  it('works without a payment provider: customers pay the restaurant', async () => {
    const options = async () =>
      (await api().get(`/public/branches/${SOHO}/payment-options`).set(anonymous).expect(200)).body;
    expect(await options()).toEqual({ online: true });
    ctx.payments.enabled = false;
    expect(await options()).toEqual({ online: false });
    await submit().expect(409);
    const direct = await submit(undefined, false).expect(201);
    expect(direct.body.paymentUrl).toBeNull();
    const [order] = await board();
    expect(order.paymentStatus).toBe('none');
    await move(order.id, 'rejected').expect(200);
    await ctx.orders.sweepPayments();
    expect(ctx.payments.refunds).toEqual([]);
    await api().get('/public/payments/nope').set(anonymous).expect(404);
  });
});

describe('Stripe', () => {
  it('opens, reads and refunds payments, and checks webhooks', async () => {
    const calls: { line: string; key?: string; account?: string; form: URLSearchParams }[] = [];
    const server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        const line = `${req.method} ${req.url}`;
        calls.push({
          line,
          key: req.headers['idempotency-key'] as string | undefined,
          account: req.headers['stripe-account'] as string | undefined,
          form: new URLSearchParams(body),
        });
        res.setHeader('content-type', 'application/json');
        if (line.includes('/refunds')) {
          if (calls.filter((c) => c.line === line).length > 1) res.statusCode = 400;
          res.end(
            JSON.stringify(
              res.statusCode === 400
                ? { error: { type: 'invalid_request_error', code: 'charge_already_refunded' } }
                : { id: 're_1', status: 'succeeded' },
            ),
          );
        } else {
          res.end(
            JSON.stringify({
              id: 'cs_1',
              url: 'https://checkout.stripe.com/c/cs_1',
              status: 'complete',
              payment_status: 'paid',
              payment_intent: 'pi_1',
            }),
          );
        }
      });
    }).listen(0);
    await once(server, 'listening');
    try {
      const webhookSecret = 'whsec_test';
      const stripe = createStripeOrderPayments({
        secretKey: 'sk_test_x',
        webhookSecret,
        server: {
          host: 'localhost',
          port: (server.address() as AddressInfo).port,
          protocol: 'http',
        },
      });
      const created = await stripe.createCheckout({
        orderId: 'order-1',
        lines: [{ name: 'Margherita', quantity: 2, unitPriceMinor: 1000 }],
        currency: 'GBP',
        accountId: 'acct_1',
        platformFeeMinor: 349,
        label: 'Pasta Place order #1',
        email: 'cara@example.com',
        paidUrl: 'http://shop.test/pay/t',
        cancelUrl: 'http://shop.test/pay/t?cancelled=1',
        expiresAt: new Date(1_800_000_000_000),
      });
      expect(created).toEqual({ id: 'cs_1', url: 'https://checkout.stripe.com/c/cs_1' });
      expect(calls[0]!.key).toBe('dishpatch-order-order-1');
      expect(Object.fromEntries(calls[0]!.form)).toMatchObject({
        mode: 'payment',
        'line_items[0][quantity]': '2',
        'line_items[0][price_data][currency]': 'gbp',
        'line_items[0][price_data][unit_amount]': '1000',
        'metadata[orderId]': 'order-1',
        customer_email: 'cara@example.com',
        'payment_intent_data[application_fee_amount]': '349',
        expires_at: '1800000000',
      });
      expect(await stripe.checkout('cs_1', 'acct_1')).toEqual({
        state: 'complete',
        paid: true,
        intentId: 'pi_1',
      });
      const refund = {
        orderId: 'order-1',
        intentId: 'pi_1',
        accountId: 'acct_1',
        platformFeeMinor: 349,
      };
      await stripe.refund(refund);
      expect(Object.fromEntries(calls.at(-1)!.form)).toMatchObject({
        payment_intent: 'pi_1',
        refund_application_fee: 'true',
      });
      // All of it on the restaurant's account.
      expect(calls.map((c) => c.account)).toEqual(['acct_1', 'acct_1', 'acct_1']);
      // Already refunded: nothing left to do.
      await stripe.refund(refund);

      const event = (type: string, metadata: object) => {
        const payload = JSON.stringify({ object: 'event', type, data: { object: { metadata } } });
        return [
          Buffer.from(payload),
          new Stripe('sk_test_x').webhooks.generateTestHeaderString({
            payload,
            secret: webhookSecret,
          }),
        ] as const;
      };
      const done = 'checkout.session.completed';
      expect(stripe.readWebhook(...event(done, { orderId: 'order-1' }))).toEqual({
        orderId: 'order-1',
      });
      // A restaurant's own invoice.
      expect(stripe.readWebhook(...event(done, { invoiceId: 'i' }))).toBeNull();
      expect(() => stripe.readWebhook(event(done, {})[0], 't=1,v1=bad')).toThrow();
    } finally {
      server.close();
    }
  });
});
