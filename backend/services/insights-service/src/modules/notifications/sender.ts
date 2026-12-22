import {
  createEvent,
  notificationFailed,
  notificationSent,
  type EventEnvelope,
} from '@dishpatch/contracts';
import type { Message, OrderInfo } from '../../generated/prisma/client.js';
import { addToOutbox } from '../../infra/events.js';
import { SERVICE } from '../../service.js';
import { addAlert } from './alerts.js';
import type { NotificationsDeps } from './deps.js';
import { settingsFor } from './settings.js';
import { renderEmail, type EmailContent, type ProblemType } from './templates.js';

export const MAX_ATTEMPTS = 5;
export const BATCH = 10;
/** A message being sent by an instance that died is taken over after this. */
export const LEASE_MS = 5 * 60_000;
/** 30 s, 2 min, 8 min, 32 min. */
export const backoff = (attempts: number) => 30_000 * 4 ** (attempts - 1);

const eventRef = (m: Message) => ({
  messageId: m.id,
  orderId: m.orderId,
  organizationId: m.organizationId,
  branchId: m.branchId,
  channel: 'email' as const,
  kind: m.kind,
});
const meta = (m: Message) => ({ producer: SERVICE, tenantId: m.organizationId });

const EMAIL_NAMES: Record<Message['kind'], string> = {
  order_accepted: 'order accepted',
  order_ready: 'ready to collect',
  on_the_way: 'on the way',
  delivered: 'delivered',
  order_problem: 'order problem',
};

/** Works through queued emails, retrying with growing gaps, and records what became of them. */
export function createSender(deps: NotificationsDeps & { now: () => Date }) {
  const { db, events, merchant, mailer, appUrl, logger, now } = deps;
  const base = appUrl.replace(/\/$/, '');

  /** Takes due messages; several instances never take the same one. */
  async function claim(): Promise<(Message & { order: OrderInfo })[]> {
    const at = now();
    const rows = await db.$queryRaw<{ id: string }[]>`
      UPDATE "notifications"."messages"
      SET status = 'sending', attempts = attempts + 1,
          next_attempt_at = ${new Date(at.getTime() + LEASE_MS)}
      WHERE id IN (
        SELECT id FROM "notifications"."messages"
        WHERE status IN ('queued', 'sending') AND next_attempt_at <= ${at}
        ORDER BY next_attempt_at
        LIMIT ${BATCH}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id`;
    return db.message.findMany({
      where: { id: { in: rows.map((r) => r.id) } },
      include: { order: true },
      orderBy: { createdAt: 'asc' },
    });
  }

  /** The restaurant's mail couldn't be delivered: they can still call the customer. */
  async function undeliverable(
    m: Message & { order: OrderInfo },
    status: 'failed' | 'bounced',
    reason: string,
  ): Promise<boolean> {
    const changed = await db.$transaction(async (tx) => {
      const { count } = await tx.message.updateMany({
        where: { id: m.id, status: m.status },
        data: { status, error: reason },
      });
      if (count === 0) return false;
      await addToOutbox(tx, [
        createEvent(notificationFailed, { ...eventRef(m), reason }, meta(m)) as EventEnvelope,
      ]);
      await addAlert(
        tx,
        {
          kind: 'email_undelivered',
          title: `Email to ${m.order.customerName} didn’t arrive`,
          body: `The “${EMAIL_NAMES[m.kind]}” email for order #${m.order.number} to ${m.recipient} wasn’t delivered.`,
          orderId: m.orderId,
          organizationId: m.organizationId,
          branchId: m.branchId,
        },
        now(),
      );
      return true;
    });
    if (changed) events.notify();
    return changed;
  }

  async function send(m: Message & { order: OrderInfo }): Promise<boolean> {
    const { order } = m;
    let providerId: string | null;
    try {
      const [branch, settings] = await Promise.all([
        merchant.branch(order.branchId),
        settingsFor(db, order.organizationId),
      ]);
      const name = branch?.organizationName ?? 'Your restaurant';
      const email = renderEmail({
        kind: m.kind,
        settings,
        restaurant: {
          name,
          phone: branch?.phone ?? null,
          timezone: branch?.timezone ?? 'UTC',
          address: branch?.address
            ? [branch.address.line1, branch.address.city].filter(Boolean).join(', ')
            : null,
        },
        order: {
          number: order.number,
          customerName: order.customerName,
          fulfillment: order.fulfillment as EmailContent['order']['fulfillment'],
          readyAt: order.readyAt,
          dropoffEtaAt: order.dropoffEtaAt,
          trackingUrl: order.trackingToken ? `${base}/track/${order.trackingToken}` : null,
          reviewUrl: order.reviewToken ? `${base}/rate/${order.reviewToken}` : null,
          problem: m.problem as { type: ProblemType; reason: string | null } | null,
        },
      });
      const sent = await mailer.send({
        to: m.recipient,
        ...email,
        fromName: name,
        ...(settings.replyTo ? { replyTo: settings.replyTo } : {}),
      });
      providerId = sent?.messageId ?? null;
    } catch (err) {
      const reason = err instanceof Error ? err.message.slice(0, 500) : String(err);
      logger.warn({ err: reason, messageId: m.id, attempts: m.attempts }, 'Email not sent');
      if (m.attempts >= MAX_ATTEMPTS) {
        await undeliverable(m, 'failed', reason);
      } else {
        await db.message.updateMany({
          where: { id: m.id, status: 'sending' },
          data: {
            status: 'queued',
            error: reason,
            nextAttemptAt: new Date(now().getTime() + backoff(m.attempts)),
          },
        });
      }
      return false;
    }
    await db.$transaction(async (tx) => {
      await tx.message.update({
        where: { id: m.id },
        data: { status: 'sent', providerId, error: null, sentAt: now() },
      });
      await addToOutbox(tx, [createEvent(notificationSent, eventRef(m), meta(m)) as EventEnvelope]);
    });
    events.notify();
    return true;
  }

  let running: Promise<number> | null = null;
  let again = false;

  /** Sends everything due now. Returns how many went out. */
  async function run(): Promise<number> {
    let sent = 0;
    do {
      again = false;
      for (;;) {
        const batch = await claim();
        for (const m of batch) if (await send(m)) sent += 1;
        if (batch.length < BATCH) break;
      }
    } while (again);
    return sent;
  }

  return {
    /** One pass at a time per instance; a call during a pass adds another round to it. */
    tick(): Promise<number> {
      if (running) {
        again = true;
        return running;
      }
      running = run().finally(() => {
        running = null;
      });
      return running;
    },

    /** The provider reports what became of an email (`providerId` is its id for it). */
    async report(
      providerId: string,
      outcome: 'delivered' | 'bounced',
      reason: string | null,
    ): Promise<void> {
      const m = await db.message.findFirst({ where: { providerId }, include: { order: true } });
      if (!m) return;
      if (outcome === 'delivered') {
        await db.message.updateMany({
          where: { id: m.id, status: { in: ['sent', 'bounced'] } },
          data: { status: 'delivered', error: null },
        });
      } else if (m.status === 'sent') {
        await undeliverable(m, 'bounced', reason ?? 'The address refused it');
      }
    },
  };
}
