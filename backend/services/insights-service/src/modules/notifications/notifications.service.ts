import { AppError, visibleBranchId, type Tenant } from '@dishpatch/common';
import {
  type CustomerMessage,
  type EmailPreview,
  type emailPreviewBody,
  type EventEnvelope,
  type listMessagesQuery,
  type NotificationSettings,
} from '@dishpatch/contracts';
import type { z } from 'zod';
import type { Message, OrderInfo, Prisma } from '../../generated/prisma/client.js';
import { createAccountSender } from './account-sender.js';
import { createFeeds } from './alerts.js';
import { onBillingEvent } from './billing.js';
import type { NotificationsDeps } from './deps.js';
import { onEvent } from './on-event.js';
import { createSender } from './sender.js';
import { settingsFor } from './settings.js';
import { renderEmail } from './templates.js';

const DAY = 24 * 60 * 60_000;
/** Customer details aren't kept longer than the send log is useful. */
const KEEP_ORDERS_DAYS = 90;
const KEEP_ALERTS_DAYS = 30;

const toMessage = (m: Message & { order: OrderInfo }): CustomerMessage => ({
  id: m.id,
  orderId: m.orderId,
  orderNumber: m.order.number,
  branchId: m.branchId,
  kind: m.kind,
  to: m.recipient,
  status: m.status,
  attempts: m.attempts,
  error: m.error,
  createdAt: m.createdAt.toISOString(),
  sentAt: m.sentAt?.toISOString() ?? null,
});

export function createNotifications(deps: NotificationsDeps) {
  const { db, logger } = deps;
  const now = deps.now ?? (() => new Date());
  const sender = createSender({ ...deps, now });
  const sendAccountMessages = createAccountSender({ ...deps, now });

  /** Sends every email that is due. Returns how many went out. */
  async function tick(): Promise<number> {
    const [customers, owners] = await Promise.all([sender.tick(), sendAccountMessages()]);
    return customers + owners;
  }

  /** Messages the caller may see: their organization's, or only their branch's. */
  const scope = (tenant: Tenant): Prisma.MessageWhereInput => {
    const branchId = visibleBranchId(tenant);
    return { organizationId: tenant.organization.id, ...(branchId ? { branchId } : {}) };
  };

  return {
    webhookSecret: deps.webhookSecret,
    ...createFeeds(db, now),
    tick,
    report: sender.report,

    /** Applies a domain event, inside the consumer's transaction. Call kick() once committed. */
    async onEvent(tx: Prisma.TransactionClient, event: EventEnvelope): Promise<void> {
      await onEvent(tx, event, now());
      await onBillingEvent(tx, event, now(), deps.appUrl);
    },

    /** Sends what's queued without waiting for the next tick. */
    kick() {
      tick().catch((err: unknown) => logger.warn({ err }, 'Sending emails failed'));
    },

    settings: (tenant: Tenant) => settingsFor(db, tenant.organization.id),

    async setSettings(
      tenant: Tenant,
      settings: NotificationSettings,
    ): Promise<NotificationSettings> {
      const data = {
        settings: settings as unknown as Prisma.InputJsonValue,
        updatedBy: tenant.actor.kind === 'user' ? tenant.actor.name : null,
      };
      await db.notificationSettings.upsert({
        where: { organizationId: tenant.organization.id },
        create: { organizationId: tenant.organization.id, ...data },
        update: data,
      });
      return settings;
    },

    /** An email as a customer would get it, with made-up order details. */
    preview(body: z.output<typeof emailPreviewBody>): EmailPreview {
      const at = (minutes: number) => new Date(now().getTime() + minutes * 60_000);
      const { subject, html } = renderEmail({
        kind: body.kind,
        settings: body.settings,
        restaurant: {
          name: body.organizationName,
          phone: '+44 20 7946 0000',
          timezone: 'UTC',
          address: '1 Example Street',
        },
        order: {
          number: 1042,
          customerName: 'Sam Taylor',
          fulfillment: body.kind === 'order_ready' ? 'pickup' : 'delivery',
          readyAt: at(20),
          dropoffEtaAt: at(35),
          trackingUrl: `${deps.appUrl.replace(/\/$/, '')}/track/example`,
          reviewUrl: `${deps.appUrl.replace(/\/$/, '')}/rate/example`,
          problem: { type: 'cancelled', reason: 'We ran out of an ingredient' },
        },
      });
      return { subject, html };
    },

    async messages(
      tenant: Tenant,
      query: z.output<typeof listMessagesQuery>,
    ): Promise<CustomerMessage[]> {
      const rows = await db.message.findMany({
        where: {
          ...scope(tenant),
          ...(query.orderId ? { orderId: query.orderId } : {}),
          ...(query.problems ? { status: { in: ['bounced', 'failed'] } } : {}),
        },
        include: { order: true },
        orderBy: { createdAt: 'desc' },
        take: query.limit,
      });
      return rows.map(toMessage);
    },

    /** Tries an undelivered email again. */
    async resend(tenant: Tenant, id: string): Promise<CustomerMessage> {
      const { count } = await db.message.updateMany({
        where: { ...scope(tenant), id, status: { in: ['bounced', 'failed'] } },
        data: { status: 'queued', attempts: 0, error: null, nextAttemptAt: now() },
      });
      if (count === 0) {
        throw new AppError(409, 'NOT_RESENDABLE', 'Only emails that didn’t arrive can be resent');
      }
      this.kick();
      return toMessage(
        await db.message.findUniqueOrThrow({ where: { id }, include: { order: true } }),
      );
    },

    async clean(): Promise<void> {
      const before = (days: number) => new Date(now().getTime() - days * DAY);
      await db.orderInfo.deleteMany({ where: { createdAt: { lt: before(KEEP_ORDERS_DAYS) } } });
      await db.accountMessage.deleteMany({
        where: { createdAt: { lt: before(KEEP_ORDERS_DAYS) } },
      });
      await db.alert.deleteMany({ where: { createdAt: { lt: before(KEEP_ALERTS_DAYS) } } });
    },
  };
}

export type Notifications = ReturnType<typeof createNotifications>;
