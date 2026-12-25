import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import Stripe from 'stripe';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createStripePayments, type Payments } from '../src/infra/payments.js';

const webhookSecret = 'whsec_test';

describe('Stripe adapter', () => {
  let server: Server;
  let payments: Payments;
  let answer: { status: number; body: unknown };
  let seen: { path: string; key: string | undefined; form: URLSearchParams };

  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        seen = {
          path: req.url!,
          key: req.headers['idempotency-key'] as string | undefined,
          form: new URLSearchParams(body),
        };
        res.writeHead(answer.status, {
          'content-type': 'application/json',
          'stripe-should-retry': 'false',
        });
        res.end(JSON.stringify(answer.body));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    payments = createStripePayments({
      secretKey: 'sk_test_123',
      webhookSecret,
      server: { host: '127.0.0.1', port: (server.address() as AddressInfo).port, protocol: 'http' },
    });
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  const charge = () =>
    payments.charge({
      paymentId: 'p1',
      customerId: 'cus_1',
      paymentMethodId: 'pm_1',
      label: 'Invoice',
      amountMinor: 1234,
      currency: 'USD',
    });

  it('says what a restaurant’s account still needs', async () => {
    answer = {
      status: 200,
      body: {
        id: 'acct_1',
        charges_enabled: false,
        payouts_enabled: false,
        details_submitted: true,
        requirements: {
          currently_due: ['individual.id_number'],
          past_due: ['individual.id_number'],
          errors: [{ code: 'x', requirement: 'y', reason: 'The document is unreadable.' }],
        },
      },
    };
    expect(await payments.account('acct_1')).toEqual({
      ready: false,
      submitted: true,
      payoutsReady: false,
      needs: ['individual.id_number'],
      problems: ['The document is unreadable.'],
    });
    expect(seen.path).toBe('/v1/accounts/acct_1');
    expect(payments.dashboardUrl).toBe('https://dashboard.stripe.com/test');
  });

  it('charges a saved card, with a key that makes repeats safe', async () => {
    answer = { status: 200, body: { id: 'pi_1', status: 'succeeded' } };
    expect(await charge()).toEqual({ status: 'succeeded', intentId: 'pi_1' });
    expect(seen.path).toBe('/v1/payment_intents');
    expect(seen.key).toBe('dishpatch-payment-p1');
    expect(Object.fromEntries(seen.form)).toMatchObject({
      amount: '1234',
      currency: 'usd',
      customer: 'cus_1',
      payment_method: 'pm_1',
      off_session: 'true',
      confirm: 'true',
      'metadata[paymentId]': 'p1',
    });
  });

  it('tells a declined card from trouble on our side', async () => {
    const error = {
      type: 'card_error',
      code: 'card_declined',
      message: 'Your card was declined.',
      payment_intent: { id: 'pi_2' },
    };
    answer = { status: 402, body: { error } };
    expect(await charge()).toEqual({
      status: 'failed',
      intentId: 'pi_2',
      reason: 'Your card was declined.',
    });
    answer = {
      status: 400,
      body: { error: { type: 'invalid_request_error', message: 'Received unknown parameter: x' } },
    };
    await expect(charge()).rejects.toThrow('unknown parameter');
    answer = { status: 401, body: { error: { message: 'Invalid API Key provided' } } };
    await expect(charge()).rejects.toThrow('Invalid API Key');
  });

  it('reads signed webhooks only', () => {
    const payload = JSON.stringify({
      id: 'evt_1',
      object: 'event',
      type: 'payment_intent.succeeded',
      data: { object: { id: 'pi_1', metadata: { paymentId: 'p1' } } },
    });
    const sign = (secret: string) =>
      new Stripe('sk_test_123').webhooks.generateTestHeaderString({ payload, secret });
    const body = Buffer.from(payload);
    expect(payments.readWebhook(body, sign(webhookSecret))).toEqual({
      kind: 'payment',
      paymentId: 'p1',
      intentId: 'pi_1',
    });
    expect(() => payments.readWebhook(body, sign('whsec_other'))).toThrow();
    expect(() => payments.readWebhook(Buffer.from(`${payload} `), sign(webhookSecret))).toThrow();
  });
});
