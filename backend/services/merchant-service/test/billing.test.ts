import {
  createEvent,
  deliveryCompleted,
  HEADERS,
  PLANS,
  type BillingOverview,
  type InvoiceDetail,
  type InvoiceSummary,
} from '@dishpatch/contracts';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { onDeliveryCompleted } from '../src/consumers/index.js';
import { invoiceLines, monthOf } from '../src/modules/billing/pricing.js';
import { as, resetDatabase, setup, token, user } from './helpers.js';

const databaseUrl = inject('databaseUrl');
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const JAN = { start: day('2027-01-01'), end: day('2027-02-01') };

describe('pricing', () => {
  const growth = { plan: 'growth', priceMinor: 9900 };

  it('uses calendar months in UTC, also across a year end', () => {
    expect(monthOf(new Date('2027-12-31T23:59:59Z'))).toEqual({
      start: day('2027-12-01'),
      end: day('2028-01-01'),
    });
  });

  it('shares a month between plans by time', () => {
    const switched = day('2027-01-11');
    const plans = [
      {
        ...growth,
        plan: 'starter',
        priceMinor: 0,
        startsAt: day('2026-12-05'),
        endsAt: switched,
      },
      { ...growth, startsAt: switched, endsAt: null },
    ];
    const { lines, totalMinor } = invoiceLines({ plans, ...JAN });
    // The free plan has no line; 21 of 31 days on the other.
    expect(lines.map((l) => l.kind)).toEqual(['subscription']);
    expect(lines[0]!.description).toContain('part of the month');
    expect(totalMinor).toBe(Math.round((9900 * 21) / 31));
  });
});

describe.skipIf(!databaseUrl)('billing (database)', () => {
  const ctx = setup(databaseUrl ?? undefined);
  const api = () => request(ctx.app);
  const owner = user('Olivia');
  const START = new Date('2027-01-01T00:00:00Z');
  const at = (iso: string) => void (ctx.clock.now = new Date(iso));
  let scope: { id: string; role: 'org_owner' };
  let headers: Record<string, string>;
  let next = 1;

  beforeEach(async () => {
    await ctx.billing.tick(); // let a pass kicked off by the last test finish
    await resetDatabase(ctx.db);
    ctx.payments.clear();
    ctx.clock.now = START;
    const org = await api().post('/organizations').set(as(owner)).send({ name: 'Pasta Place' });
    scope = { id: org.body.id, role: 'org_owner' };
    headers = as(owner, scope);
  });
  afterAll(() => ctx.db.$disconnect());

  const overview = async () =>
    (await api().get('/billing').set(headers).expect(200)).body as BillingOverview;
  const invoices = async () =>
    (await api().get('/billing/invoices').set(headers).expect(200)).body as InvoiceSummary[];
  const invoice = async (id: string) =>
    (await api().get(`/billing/invoices/${id}`).set(headers).expect(200)).body as InvoiceDetail;
  const events = async (type: string) =>
    (
      await ctx.db.outboxEvent.findMany({
        where: { eventType: type },
        orderBy: { createdAt: 'asc' },
      })
    ).map((e) => (e.envelope as { payload: Record<string, unknown> }).payload);
  const sessionOf = (url: string) => url.split('/').pop()!;

  /** A courier completes a delivery; returns the event, to deliver it again. */
  async function deliver(iso: string, distanceKm = 2, zoneSurchargeMinor = 0) {
    const n = String(next++).padStart(12, '0');
    const event = createEvent(
      deliveryCompleted,
      {
        deliveryId: `10000000-0000-4000-8000-${n}`,
        orderId: `20000000-0000-4000-8000-${n}`,
        organizationId: scope.id,
        branchId: '30000000-0000-4000-8000-000000000001',
        courierId: 'c',
        courierName: 'Ada',
        at: iso,
        hasProof: true,
        durationSeconds: 600,
        distanceKm,
        zoneName: 'Soho',
        zoneSurchargeMinor,
      },
      { producer: 'test' },
    );
    const deps = {
      db: ctx.db,
      billing: ctx.billing,
      events: { publish: async () => undefined, notify: () => undefined },
    };
    await onDeliveryCompleted(deps, event);
    return () => onDeliveryCompleted(deps, event);
  }

  async function addCard(last4 = '4242') {
    const page = await api().post('/billing/card').set(headers).expect(200);
    const sessionId = sessionOf(page.body.url);
    ctx.payments.complete(sessionId, last4);
    await api().post('/billing/checkout/confirm').set(headers).send({ sessionId }).expect(200);
    await ctx.billing.tick();
    return sessionId;
  }

  /** On a paid plan from the first of January, without a card. */
  async function onGrowth() {
    ctx.payments.enabled = false;
    await api().put('/billing/plan').set(headers).send({ plan: 'growth' }).expect(200);
    ctx.payments.enabled = true;
  }

  it('bills a month: the plan and nothing for its deliveries, card charged', async () => {
    expect(await overview()).toMatchObject({ plan: 'starter', status: 'active', card: null });
    await api().put('/billing/plan').set(headers).send({ plan: 'growth' }).expect(409);
    await addCard();
    await api().put('/billing/plan').set(headers).send({ plan: 'growth' }).expect(200);

    let again: () => Promise<void> = async () => undefined;
    for (let i = 0; i < 2; i++) again = await deliver('2027-01-10T12:00:00Z');
    await again(); // redelivered: counted once
    await deliver('2027-01-31T23:59:00Z', 6.2, 150);
    expect(await events('usage.recorded')).toHaveLength(3);

    expect((await events('usage.recorded'))[2]).toMatchObject({ feeMinor: 0, surchargeMinor: 0 });

    const total = PLANS.growth.priceMinor;
    const before = await overview();
    expect(before).toMatchObject({
      deliveries: 3,
      card: { brand: 'visa', last4: '4242' },
    });
    expect(before.estimate.totalMinor).toBe(total);

    // Within the hour after midnight, late events may still come in.
    at('2027-02-01T00:30:00Z');
    await ctx.billing.tick();
    expect(await invoices()).toEqual([]);
    at('2027-02-01T01:00:00Z');
    await ctx.billing.tick();
    await ctx.billing.tick();

    const [issued, ...others] = await invoices();
    expect(others).toEqual([]);
    expect(issued).toMatchObject({ status: 'paid', totalMinor: total, failures: 0 });
    expect(ctx.payments.charges).toEqual([
      expect.objectContaining({ amountMinor: total, currency: 'USD', paymentMethodId: 'pm_4242' }),
    ]);
    const detail = await invoice(issued!.id);
    expect(detail.billedTo).toBe('Pasta Place');
    expect(detail.lines.map((l) => l.kind)).toEqual(['subscription']);
    expect(detail.lines.reduce((sum, l) => sum + l.amountMinor, 0)).toBe(total);
    expect(detail.deliveries).toHaveLength(3);
    expect(detail.payments).toMatchObject([{ status: 'succeeded', card: 'Visa •••• 4242' }]);

    expect(await events('invoice.issued')).toMatchObject([
      { totalMinor: total, billingEmails: [owner.email], card: 'Visa •••• 4242' },
    ]);
    expect(await events('payment.succeeded')).toHaveLength(1);
    expect(await overview()).toMatchObject({
      deliveries: 0,
      periodStart: '2027-02-01T00:00:00.000Z',
    });

    const pdf = await api()
      .get(`/billing/invoices/${issued!.id}/pdf`)
      .set(headers)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect(200)
      .expect('content-type', /application\/pdf/);
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('issues nothing for a free month, and catches up on several', async () => {
    // Deliveries alone cost nothing.
    await deliver('2027-01-10T12:00:00Z');
    at('2027-02-02T00:00:00Z');
    await ctx.billing.tick();
    expect(await invoices()).toEqual([]);
    await onGrowth();
    at('2027-04-02T00:00:00Z');
    await ctx.billing.tick();
    expect((await invoices()).map((i) => [i.periodStart.slice(0, 7), i.totalMinor])).toEqual([
      ['2027-03', 9900],
      ['2027-02', Math.round((9900 * 27) / 28)],
    ]);
    // A delivery reported after its month was invoiced counts in the next.
    await deliver('2027-03-31T23:00:00Z');
    expect((await overview()).deliveries).toBe(1);
  });

  it('retries a failing card, then switches the extras off, and recovers with a new one', async () => {
    await addCard('0002');
    await api().put('/billing/plan').set(headers).send({ plan: 'scale' }).expect(200);
    const declined = { status: 'failed' as const, reason: 'Your card was declined.' };
    ctx.payments.outcomes.push(declined, declined, declined, declined);
    for (const [when, status, failures] of [
      ['2027-02-01T02:00:00Z', 'past_due', 1],
      ['2027-02-02T02:00:00Z', 'past_due', 1], // too early
      ['2027-02-04T02:00:00Z', 'past_due', 2],
      ['2027-02-09T02:00:00Z', 'past_due', 3],
      ['2027-02-16T02:00:00Z', 'unpaid', 4],
      ['2027-02-28T02:00:00Z', 'unpaid', 4], // no more automatic tries
    ] as const) {
      at(when);
      await ctx.billing.tick();
      expect((await overview()).status).toBe(status);
      expect((await invoices())[0]).toMatchObject({ failures, status: 'open' });
    }
    const failed = await events('payment.failed');
    expect(failed.map((e) => [e.attempt, e.nextAttemptAt])).toEqual([
      [1, '2027-02-04T02:00:00.000Z'],
      [2, '2027-02-09T02:00:00.000Z'],
      [3, '2027-02-16T02:00:00.000Z'],
      [4, null],
    ]);
    expect(failed[0]).toMatchObject({ reason: declined.reason, billingEmails: [owner.email] });

    const entitlements = async () =>
      (
        await api()
          .get(`/internal/entitlements/${scope.id}`)
          .set(HEADERS.internalToken, token)
          .expect(200)
      ).body;
    expect(await entitlements()).toMatchObject({ plan: 'scale', status: 'unpaid', branchLimit: 2 });

    // The new card pays what is overdue right away; the old one is dropped.
    await addCard('4242');
    expect((await invoices())[0]).toMatchObject({ status: 'paid' });
    expect(await entitlements()).toMatchObject({ status: 'active', branchLimit: null });
    expect(ctx.payments.removed).toEqual(['pm_0002']);
  });

  it('never charges twice when Stripe’s answer is lost', async () => {
    await addCard();
    await deliver('2027-01-10T12:00:00Z');
    await onGrowth();
    const usage = await api()
      .get('/internal/analytics/usage')
      .set(HEADERS.internalToken, token)
      .expect(200);
    expect(usage.body).toMatchObject({ next: null, rows: [{ organizationId: scope.id }] });
    ctx.payments.outcomes.push(new Error('socket hang up'));
    at('2027-02-01T02:00:00Z');
    await ctx.billing.tick();
    expect((await invoices())[0]).toMatchObject({ status: 'open', failures: 0 });
    at('2027-02-01T02:15:00Z');
    await ctx.billing.tick();
    expect((await invoices())[0]).toMatchObject({ status: 'paid' });
    const [first, second] = ctx.payments.charges;
    expect(second!.paymentId).toBe(first!.paymentId);
  });

  it('settles by webhook, once, and only when it is signed', async () => {
    await addCard();
    await deliver('2027-01-10T12:00:00Z');
    await onGrowth();
    ctx.payments.outcomes.push({ status: 'processing' });
    at('2027-02-01T02:00:00Z');
    await ctx.billing.tick();
    expect((await invoices())[0]).toMatchObject({ status: 'open', failures: 0 });

    const { paymentId } = ctx.payments.charges[0]!;
    const hook = (signature: string) =>
      api()
        .post('/public/webhooks/stripe')
        .set(HEADERS.internalToken, token)
        .set('stripe-signature', signature)
        .send({ kind: 'payment', paymentId, intentId: `pi_${paymentId}` });
    await hook('forged').expect(400);
    expect((await invoices())[0]).toMatchObject({ status: 'open' });
    await hook('good').expect(204);
    await hook('good').expect(204);
    expect((await invoices())[0]).toMatchObject({ status: 'paid' });
    expect(await events('payment.succeeded')).toHaveLength(1);
  });

  it('lets an owner pay by hand, without the card being charged meanwhile', async () => {
    await deliver('2027-01-10T12:00:00Z');
    await onGrowth();
    at('2027-02-01T02:00:00Z');
    await ctx.billing.tick(); // no card on file
    const [open] = await invoices();
    expect(open).toMatchObject({ status: 'open', failures: 1 });

    const pay = () => api().post(`/billing/invoices/${open!.id}/pay`).set(headers);
    const page = await pay().expect(200);
    expect((await pay().expect(200)).body).toEqual(page.body); // the same page, not a second one

    at('2027-02-04T02:00:00Z');
    const other = await addCard('5555');
    expect(ctx.payments.charges).toHaveLength(1); // the page was abandoned days ago
    expect((await invoices())[0]).toMatchObject({ status: 'paid' });
    await pay().expect(409);
    expect(ctx.payments.checkouts.get(sessionOf(page.body.url))!.state).toBe('expired');
    expect(ctx.payments.checkouts.get(other)!.state).toBe('complete');
  });

  it('settles an invoice paid on Stripe’s page and keeps that card', async () => {
    await deliver('2027-01-10T12:00:00Z');
    await onGrowth();
    at('2027-02-01T02:00:00Z');
    await ctx.billing.tick();
    const [open] = await invoices();
    const page = await api().post(`/billing/invoices/${open!.id}/pay`).set(headers).expect(200);
    const sessionId = sessionOf(page.body.url);
    ctx.payments.complete(sessionId, '1881');
    const confirm = () => api().post('/billing/checkout/confirm').set(headers).send({ sessionId });
    expect((await confirm().expect(200)).body).toMatchObject({
      status: 'active',
      overdueMinor: 0,
      card: { last4: '1881' },
    });
    await confirm().expect(200);
    expect(await events('payment.succeeded')).toHaveLength(1);

    // A removed card stays removed, even if its page is reported again.
    await api().delete('/billing/card').set(headers).expect(200);
    expect((await confirm().expect(200)).body.card).toBeNull();
  });

  it('issues invoices without charging when payments are not set up', async () => {
    ctx.payments.enabled = false;
    await api().put('/billing/plan').set(headers).send({ plan: 'growth' }).expect(200);
    at('2027-02-01T02:00:00Z');
    await ctx.billing.tick();
    expect((await invoices())[0]).toMatchObject({ status: 'open', failures: 0 });
    expect((await overview()).status).toBe('active');
    await api().post('/billing/card').set(headers).expect(503);
  });

  it('applies downgrades at the end of the month, if everything fits', async () => {
    await addCard();
    const plan = (id: string) => api().put('/billing/plan').set(headers).send({ plan: id });
    await plan('scale').expect(200);
    const branch = (name: string) =>
      api()
        .post('/branches')
        .set(headers)
        .send({
          name,
          address: { line1: '1 St', city: 'London', country: 'UK' },
          deliveryRadiusKm: 3,
          timezone: 'Europe/London',
        });
    for (const name of ['A', 'B', 'C']) await branch(name).expect(201);
    expect((await plan('starter').expect(403)).body.error.code).toBe('PLAN_LIMIT');

    expect((await plan('growth').expect(200)).body).toMatchObject({
      plan: 'scale',
      pendingPlan: 'growth',
    });
    expect((await plan('scale').expect(200)).body.pendingPlan).toBeNull(); // called off
    await plan('growth').expect(200);
    at('2027-02-01T02:00:00Z');
    await ctx.billing.tick();
    expect(await overview()).toMatchObject({ plan: 'growth', pendingPlan: null });
    expect((await invoices())[0]!.totalMinor).toBe(PLANS.scale.priceMinor);
    expect((await overview()).estimate.totalMinor).toBe(PLANS.growth.priceMinor);
  });

  it('holds branches to the plan, also when two are added at once', async () => {
    const branch = () =>
      api()
        .post('/branches')
        .set(headers)
        .send({
          name: 'X',
          address: { line1: '1 St', city: 'London', country: 'UK' },
          deliveryRadiusKm: 3,
          timezone: 'Europe/London',
        });
    const statuses = (await Promise.all([branch(), branch(), branch()])).map((r) => r.status);
    expect(statuses.sort()).toEqual([201, 201, 403]);
  });

  it('connects the restaurant’s own Stripe account for its customers’ payments', async () => {
    const status = async () =>
      (await api().get('/billing/account').set(headers).expect(200)).body.status as string;
    const connect = () => api().post('/billing/account/connect').set(headers);
    const { body: branch } = await api()
      .post('/branches')
      .set(headers)
      .send({
        name: 'Soho',
        address: { line1: '1 St', city: 'London', country: 'UK' },
        deliveryRadiusKm: 3,
        timezone: 'Europe/London',
      })
      .expect(201);
    const seenByOrders = async () =>
      (
        await api()
          .get(`/internal/branches/${branch.id}`)
          .set(HEADERS.internalToken, token)
          .expect(200)
      ).body.stripeAccountId as string | null;

    expect(await status()).toBe('none');
    ctx.payments.connectOff = true;
    expect((await connect().expect(503)).body.error.code).toBe('CONNECT_OFF');
    ctx.payments.connectOff = false;

    const pages = await Promise.all([connect().expect(200), connect().expect(200)]);
    expect(pages[1].body).toEqual(pages[0].body); // one account, however often it is clicked
    const accountId = sessionOf(pages[0].body.url);
    expect(await status()).toBe('incomplete');
    expect(await seenByOrders()).toBeNull();
    const stripeSays = (change: object) =>
      ctx.payments.accounts.set(accountId, {
        ...ctx.payments.accounts.get(accountId)!,
        ...change,
      });
    // The form was sent, but Stripe wants more: that's up to the restaurant, not a wait.
    stripeSays({ submitted: true, needs: ['individual.id_number'], problems: ['Unreadable'] });
    expect((await api().get('/billing/account').set(headers).expect(200)).body).toEqual({
      status: 'incomplete',
      accountId,
      needs: ['individual.id_number'],
      problems: ['Unreadable'],
      payoutsReady: false,
      dashboardUrl: 'https://stripe.test/dashboard',
    });
    stripeSays({ needs: [], problems: [] });
    expect(await status()).toBe('review');
    // Orders notice by themselves, before the owner looks again.
    expect(await seenByOrders()).toBeNull();
    stripeSays({ ready: true });
    expect(await seenByOrders()).toBe(accountId);
    expect(await status()).toBe('ready');

    // Disconnected on Stripe's side.
    ctx.payments.accounts.delete(accountId);
    expect(await status()).toBe('none');
    expect(await seenByOrders()).toBeNull();

    ctx.payments.enabled = false;
    expect(await status()).toBe('off');
    await connect().expect(503);
    const manager = as(user('Marco'), { id: scope.id, role: 'branch_manager', branchId: scope.id });
    await api().get('/billing/account').set(manager).expect(403);
    await api().post('/billing/account/connect').set(manager).expect(403);
  });

  it('is for owners of that organization only', async () => {
    const manager = as(user('Marco'), { id: scope.id, role: 'branch_manager', branchId: scope.id });
    await api().get('/billing').set(manager).expect(403);
    await onGrowth();
    at('2027-02-01T02:00:00Z');
    await ctx.billing.tick();
    const [mine] = await invoices();
    const other = await api().post('/organizations').set(as(owner)).send({ name: 'Other' });
    const elsewhere = as(owner, { id: other.body.id, role: 'org_owner' });
    await api().get(`/billing/invoices/${mine!.id}`).set(elsewhere).expect(404);
    await api().post(`/billing/invoices/${mine!.id}/pay`).set(elsewhere).expect(404);
    const page = await api().post('/billing/card').set(headers).expect(200);
    ctx.payments.complete(sessionOf(page.body.url), '4242');
    await api()
      .post('/billing/checkout/confirm')
      .set(elsewhere)
      .send({ sessionId: sessionOf(page.body.url) })
      .expect(404);
  });
});
