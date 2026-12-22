import {
  createEvent,
  DEFAULT_NOTIFICATION_SETTINGS,
  deliveryCreated,
  deliveryFailed,
  deliveryPickedUp,
  deliveryUnassignable,
  invoiceIssued,
  orderAccepted,
  orderCreated,
  orderReadyForPickup,
  orderRejected,
  orderStatusChanged,
  paymentFailed,
  type EventEnvelope,
  type OrderStatus,
} from '@dishpatch/contracts';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { handleEvent } from '../src/consumers/index.js';
import { renderEmail, textOn } from '../src/modules/notifications/templates.js';
import {
  asMember,
  asOps,
  ORG,
  resetDatabase,
  setup,
  SOHO,
  token,
  WEBHOOK_SECRET,
} from './helpers.js';

const databaseUrl = inject('databaseUrl');

describe('email templates', () => {
  it('escape what customers and restaurants typed', () => {
    const email = renderEmail({
      kind: 'order_problem',
      settings: { ...DEFAULT_NOTIFICATION_SETTINGS, signature: '<script>1</script>' },
      restaurant: { name: 'A & "B"', phone: null, timezone: 'UTC', address: null },
      order: {
        number: 1,
        customerName: '<b>Eve</b>',
        fulfillment: 'delivery',
        readyAt: null,
        dropoffEtaAt: null,
        trackingUrl: null,
        reviewUrl: null,
        problem: { type: 'cancelled', reason: '<img src=x>' },
      },
    });
    expect(email.html).not.toMatch(/<script|<b>|<img/);
    expect(email.html).toContain('A &amp; &quot;B&quot;');
    expect(email.text).toContain('Reason: <img src=x>');
  });

  it('keep button text readable on any accent', () => {
    expect(textOn('#b84a2b')).toBe('#ffffff');
    expect(textOn('#ffe066')).toBe('#000000');
  });
});

describe.skipIf(!databaseUrl)('notifications (database)', () => {
  const ctx = setup(databaseUrl ?? undefined);
  const api = () => request(ctx.app);
  const owner = asMember('org_owner');
  const ORDER = '50000000-0000-4000-8000-000000000001';
  const NOON = new Date('2027-01-11T12:00:00Z');
  const minutes = (n: number) => new Date(NOON.getTime() + n * 60_000);
  const ref = { orderId: ORDER, organizationId: ORG, branchId: SOHO, number: 7 };
  const deliveryRef = {
    deliveryId: '60000000-0000-4000-8000-000000000001',
    orderId: ORDER,
    organizationId: ORG,
    branchId: SOHO,
  };
  const meta = { producer: 'test' };

  beforeEach(async () => {
    await ctx.notifications.tick(); // let a pass started by the last test finish
    await resetDatabase(ctx.db);
    ctx.clock.now = NOON;
    ctx.emails.length = 0;
    ctx.provider.error = null;
  });
  afterAll(() => ctx.db.$disconnect());

  const receive = async (event: EventEnvelope, at = ctx.clock.now) => {
    await handleEvent(ctx, { ...event, occurredAt: at.toISOString() });
    await ctx.notifications.tick();
  };
  const placed = (fulfillment: 'delivery' | 'pickup', email: string | null = 'cara@example.com') =>
    receive(
      createEvent(
        orderCreated,
        {
          ...ref,
          channel: 'web',
          status: 'received',
          fulfillment,
          customer: { name: 'Cara Customer', phone: null, email },
          deliveryAddress: null,
          items: [],
          currency: 'GBP',
          subtotalMinor: 1000,
          totalMinor: 1000,
          prepTimeMinutes: 15,
        },
        meta,
      ),
    );
  const accepted = (fulfillment: 'delivery' | 'pickup') =>
    receive(
      createEvent(
        orderAccepted,
        { ...ref, fulfillment, prepTimeMinutes: 15, readyAt: minutes(15).toISOString() },
        meta,
      ),
    );
  const dispatched = () =>
    createEvent(
      deliveryCreated,
      {
        ...deliveryRef,
        zoneId: null,
        readyAt: minutes(15).toISOString(),
        trackingToken: 'secret-link',
      },
      meta,
    );
  const moved = (from: OrderStatus, to: OrderStatus, reason: string | null = null) =>
    receive(createEvent(orderStatusChanged, { ...ref, from, to, reason }, meta));
  const outbox = async (type: string) =>
    (await ctx.db.outboxEvent.findMany({ where: { eventType: type } })).length;
  const messages = async (as = owner) =>
    (await api().get('/notifications/messages').set(as).expect(200)).body;

  it('emails a delivery customer on acceptance (with the link), on the way, and delivered', async () => {
    await placed('delivery');
    await accepted('delivery');
    expect(ctx.emails).toHaveLength(0); // waits for the tracking link

    const created = dispatched();
    await receive(created);
    await receive(created); // redelivered
    await receive(dispatched()); // published twice
    expect(ctx.emails).toHaveLength(1);
    expect(ctx.emails[0]).toMatchObject({
      to: 'cara@example.com',
      fromName: 'Pasta Place',
      subject: 'Pasta Place is preparing your order #7',
    });
    expect(ctx.emails[0]!.text).toContain('https://app.example.com/track/secret-link');
    // 12:15 UTC, in the restaurant's time zone.
    expect(ctx.emails[0]!.text).toMatch(/1:15\sPM/);

    await receive(
      createEvent(
        deliveryPickedUp,
        {
          ...deliveryRef,
          courierId: 'c',
          courierName: 'Ada',
          at: minutes(16).toISOString(),
          dropoffEtaAt: minutes(30).toISOString(),
        },
        meta,
      ),
    );
    await moved('ready_for_pickup', 'picked_up');
    await moved('picked_up', 'delivered');
    expect(ctx.emails.map((e) => e.subject).slice(1)).toEqual([
      'Your order #7 is on the way',
      'Your order #7 has been delivered',
    ]);
    expect(ctx.emails[1]!.text).toMatch(/1:30\sPM/);
    expect(await outbox('notification.sent')).toBe(3);
    expect(await messages()).toHaveLength(3);
  });

  it('emails pickup customers when it is accepted and ready, not when they collect it', async () => {
    await placed('pickup');
    await accepted('pickup');
    await receive(createEvent(orderReadyForPickup, { ...ref, fulfillment: 'pickup' }, meta));
    await moved('ready_for_pickup', 'picked_up');
    expect(ctx.emails.map((e) => e.subject)).toEqual([
      'Pasta Place is preparing your order #7',
      'Your order #7 is ready to collect',
    ]);
    expect(ctx.emails[0]!.text).not.toContain('/track/');
  });

  it('retries an event that overtook its order, and skips orders without an email', async () => {
    const created = dispatched();
    await expect(receive(created)).rejects.toThrow('not known yet');
    await placed('delivery');
    await receive(created);
    expect(ctx.emails).toHaveLength(1);

    await resetDatabase(ctx.db);
    await placed('delivery', null);
    await receive(dispatched());
    expect(ctx.emails).toHaveLength(1);
  });

  it('does not send stale news after a long outage', async () => {
    await placed('delivery');
    ctx.clock.now = minutes(7 * 60);
    await receive(dispatched(), minutes(1));
    expect(ctx.emails).toHaveLength(0);
  });

  it('sends what the restaurant chose, in its branding, but always reports problems', async () => {
    const settings = {
      enabled: { order_accepted: false, order_ready: true, on_the_way: true, delivered: false },
      accentColor: '#123456',
      logoUrl: 'https://cdn.example.com/logo.png',
      replyTo: 'hello@pasta.example',
      signature: 'Ciao!',
    };
    await api()
      .put('/notifications/settings')
      .set(asMember('branch_manager', SOHO))
      .send(settings)
      .expect(403);
    await api()
      .put('/notifications/settings')
      .set(owner)
      .send({ ...settings, logoUrl: 'javascript:1' })
      .expect(400);
    await api().put('/notifications/settings').set(owner).send(settings).expect(200);
    expect((await api().get('/notifications/settings').set(owner)).body).toEqual(settings);

    await placed('delivery');
    await receive(dispatched());
    expect(ctx.emails).toHaveLength(0);
    await moved('accepted', 'cancelled', 'Out of pasta');
    expect(ctx.emails).toHaveLength(1);
    expect(ctx.emails[0]).toMatchObject({ replyTo: 'hello@pasta.example' });
    expect(ctx.emails[0]!.text).toContain('Reason: Out of pasta');
    expect(ctx.emails[0]!.text).toContain('Ciao!');
    expect(ctx.emails[0]!.html).toContain('#123456');
    expect(ctx.emails[0]!.html).toContain('https://cdn.example.com/logo.png');

    const preview = await api()
      .post('/notifications/preview')
      .set(owner)
      .send({ kind: 'on_the_way', settings, organizationName: 'Pasta Place' })
      .expect(200);
    expect(preview.body.html).toContain('#123456');
  });

  it('retries with growing gaps, gives up after five, and lets the restaurant resend', async () => {
    ctx.provider.error = 'Brevo responded 500';
    await placed('delivery');
    await receive(dispatched());
    expect((await messages())[0]).toMatchObject({ status: 'queued', attempts: 1 });
    expect(await ctx.notifications.tick()).toBe(0); // not due yet
    expect((await messages())[0].attempts).toBe(1);
    for (const wait of [1, 3, 11, 43]) {
      ctx.clock.now = minutes(wait);
      await ctx.notifications.tick();
    }
    const [failed] = await messages();
    expect(failed).toMatchObject({ status: 'failed', attempts: 5, error: 'Brevo responded 500' });
    expect(await outbox('notification.failed')).toBe(1);
    const feed = (await api().get('/notifications/feed').set(owner).expect(200)).body;
    expect(feed.notifications[0]).toMatchObject({ kind: 'email_undelivered', orderId: ORDER });

    ctx.provider.error = null;
    const other = asMember('org_owner', null, '10000000-0000-4000-8000-000000000002');
    await api().post(`/notifications/messages/${failed.id}/resend`).set(other).expect(409);
    await api().post(`/notifications/messages/${failed.id}/resend`).set(owner).expect(200);
    await ctx.notifications.tick();
    expect((await messages())[0]).toMatchObject({ status: 'sent', error: null });
    expect(await messages(other)).toEqual([]);
  });

  it('records what Brevo reports', async () => {
    await placed('delivery');
    await receive(dispatched());
    const report = (body: object, secret = WEBHOOK_SECRET) =>
      api().post(`/public/webhooks/brevo/${secret}`).set('x-internal-token', token).send(body);
    await report({ event: 'delivered', 'message-id': 'x' }, 'wrong').expect(404);
    await report({ event: 'opened', 'message-id': 'unknown' }).expect(204);

    const { providerId } = await ctx.db.message.findFirstOrThrow();
    const bounce = { event: 'soft_bounce', 'message-id': providerId, reason: 'mailbox full' };
    await report(bounce).expect(204);
    await report(bounce).expect(204); // repeated
    expect((await messages())[0]).toMatchObject({ status: 'bounced', error: 'mailbox full' });
    expect(await outbox('notification.failed')).toBe(1);
    await report({ event: 'delivered', 'message-id': providerId }).expect(204);
    expect((await messages())[0]).toMatchObject({ status: 'delivered', error: null });
  });

  it('notifies the restaurant and ops in the app, each with their own unread count', async () => {
    await placed('delivery');
    await receive(createEvent(orderRejected, { ...ref, reason: null, automatic: true }, meta));
    await receive(
      createEvent(
        deliveryUnassignable,
        { ...deliveryRef, readyAt: NOON.toISOString(), attempts: 4 },
        meta,
      ),
    );
    await receive(
      createEvent(
        deliveryFailed,
        { ...deliveryRef, courierId: 'c', courierName: 'Ada', reason: 'refused', note: null },
        meta,
      ),
    );
    const feed = async (path: string, as: Record<string, string>) =>
      (await api().get(path).set(as).expect(200)).body;
    const staff = asMember('branch_staff', SOHO);
    const elsewhere = asMember('branch_staff', '20000000-0000-4000-8000-000000000002');
    expect(await feed('/notifications/feed', staff)).toMatchObject({ unread: 3 });
    expect(await feed('/notifications/feed', elsewhere)).toEqual({ notifications: [], unread: 0 });
    expect(await feed('/ops/notifications/feed', asOps())).toMatchObject({ unread: 2 });
    await api().get('/ops/notifications/feed').set(owner).expect(403);

    await api().post('/notifications/feed/read').set(staff).expect(204);
    expect(await feed('/notifications/feed', staff)).toMatchObject({ unread: 0 });
    expect(await feed('/ops/notifications/feed', asOps())).toMatchObject({ unread: 2 });
  });

  it('writes to owners about invoices and failed payments, and tells ops when it gives up', async () => {
    const invoice = {
      organizationId: ORG,
      invoiceId: '70000000-0000-4000-8000-000000000001',
      number: 'DP-000001',
      totalMinor: 12345,
      currency: 'USD',
      organizationName: 'Pasta <Place>',
      billingEmails: ['olive@example.com', 'omar@example.com'],
    };
    const issued = createEvent(
      invoiceIssued,
      {
        ...invoice,
        periodStart: '2026-12-01T00:00:00.000Z',
        periodEnd: '2027-01-01T00:00:00.000Z',
        card: 'Visa •••• 4242',
      },
      meta,
    );
    ctx.provider.error = 'provider down';
    await receive(issued);
    expect(ctx.emails).toEqual([]);
    ctx.provider.error = null;
    ctx.clock.now = minutes(1);
    await receive(issued); // redelivered: not queued twice
    expect(ctx.emails.map((e) => e.to).sort()).toEqual(invoice.billingEmails);
    expect(ctx.emails[0]).toMatchObject({
      subject: 'Your Dishpatch invoice for December 2026: $123.45',
    });
    expect(ctx.emails[0]!.html).toContain('Pasta &lt;Place&gt;');
    expect(ctx.emails[0]!.text).toContain('https://app.example.com/dashboard/billing');

    const failed = (attempt: number, nextAttemptAt: string | null) =>
      receive(
        createEvent(
          paymentFailed,
          { ...invoice, reason: 'Your card was declined.', attempt, nextAttemptAt },
          meta,
        ),
      );
    const unread = async (path: string, as: Record<string, string>) =>
      (await api().get(path).set(as).expect(200)).body.unread;
    await failed(1, '2027-01-14T12:00:00.000Z');
    expect(ctx.emails.at(-1)!.text).toContain(
      'Your card was declined.\nWe’ll try again on January 14',
    );
    expect(await unread('/ops/notifications/feed', asOps())).toBe(0);
    await failed(4, null);
    expect(ctx.emails).toHaveLength(6);
    expect(await unread('/notifications/feed', owner)).toBe(2);
    expect(await unread('/notifications/feed', asMember('branch_staff', SOHO))).toBe(0);
    expect(await unread('/ops/notifications/feed', asOps())).toBe(1);
  });
});
