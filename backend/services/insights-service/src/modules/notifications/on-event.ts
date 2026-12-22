import {
  deliveryAssigned,
  deliveryCreated,
  deliveryFailed,
  deliveryPickedUp,
  deliveryUnassignable,
  etaUpdated,
  orderAccepted,
  orderCreated,
  orderPrepTimeChanged,
  orderReadyForPickup,
  orderRejected,
  orderStatusChanged,
  type EventEnvelope,
  type MessageKind,
} from '@dishpatch/contracts';
import { z } from 'zod';
import type { OrderInfo, Prisma } from '../../generated/prisma/client.js';
import { addAlert } from './alerts.js';
import { settingsFor } from './settings.js';
import type { ProblemType } from './templates.js';

type Tx = Prisma.TransactionClient;

/** Catching up after hours offline: telling customers about long-gone orders only confuses. */
const TOO_LATE_MS = 6 * 60 * 60_000;

/** What delivery.assigned, delivery.picked_up and eta.updated have in common. */
const withDropoffEta = z.object({ orderId: z.string(), dropoffEtaAt: z.string().nullable() });

const FAILURE_TEXT: Record<string, string> = {
  customer_unreachable: 'the courier couldn’t reach the customer',
  address_not_found: 'the courier couldn’t find the address',
  refused: 'the customer refused it',
  unsafe: 'it wasn’t safe to deliver',
  other: 'the courier couldn’t deliver it',
};

/**
 * Keeps this module's copy of each order, and turns events into customer emails (queued here, sent
 * by the sender) and in-app notifications. Runs inside the consumer's transaction.
 */
export async function onEvent(tx: Tx, event: EventEnvelope, now: Date): Promise<void> {
  /** Throws for an order not seen yet: its order.created may still be on its way (retried). */
  async function orderOf(orderId: string): Promise<OrderInfo> {
    const order = await tx.orderInfo.findUnique({ where: { orderId } });
    if (!order) throw new Error(`Order ${orderId} is not known yet`);
    return order;
  }
  const update = (orderId: string, data: Prisma.OrderInfoUpdateManyMutationInput) =>
    tx.orderInfo.updateMany({ where: { orderId }, data });

  async function email(
    order: OrderInfo,
    kind: MessageKind,
    problem?: { type: ProblemType; reason: string | null },
  ) {
    if (!order.customerEmail) return;
    if (now.getTime() - Date.parse(event.occurredAt) > TOO_LATE_MS) return;
    if (kind !== 'order_problem') {
      const { enabled } = await settingsFor(tx, order.organizationId);
      if (!enabled[kind]) return;
    }
    // One email of each kind per order, however often its event comes.
    await tx.message.createMany({
      data: {
        orderId: order.orderId,
        organizationId: order.organizationId,
        branchId: order.branchId,
        kind,
        recipient: order.customerEmail,
        problem,
        nextAttemptAt: now,
        createdAt: now,
      },
      skipDuplicates: true,
    });
  }

  switch (event.type) {
    case orderCreated.type: {
      const p = orderCreated.payload.parse(event.payload);
      await tx.orderInfo.createMany({
        data: {
          orderId: p.orderId,
          organizationId: p.organizationId,
          branchId: p.branchId,
          number: p.number,
          fulfillment: p.fulfillment,
          customerName: p.customer.name,
          customerEmail: p.customer.email,
          reviewToken: p.reviewToken ?? null,
          createdAt: new Date(event.occurredAt),
        },
        skipDuplicates: true,
      });
      return;
    }
    case orderAccepted.type: {
      const p = orderAccepted.payload.parse(event.payload);
      const order = await orderOf(p.orderId);
      await update(p.orderId, { readyAt: new Date(p.readyAt) });
      // Deliveries: once dispatch has it, with the tracking link (delivery.created below).
      if (p.fulfillment === 'pickup') await email(order, 'order_accepted');
      return;
    }
    case deliveryCreated.type: {
      const p = deliveryCreated.payload.parse(event.payload);
      const order = await orderOf(p.orderId);
      await update(p.orderId, {
        readyAt: new Date(p.readyAt),
        trackingToken: p.trackingToken ?? null,
      });
      await email(order, 'order_accepted');
      return;
    }
    case orderPrepTimeChanged.type: {
      const p = orderPrepTimeChanged.payload.parse(event.payload);
      await update(p.orderId, { readyAt: new Date(p.readyAt) });
      return;
    }
    case deliveryAssigned.type:
    case deliveryPickedUp.type:
    case etaUpdated.type: {
      const p = withDropoffEta.parse(event.payload);
      if (p.dropoffEtaAt) await update(p.orderId, { dropoffEtaAt: new Date(p.dropoffEtaAt) });
      return;
    }
    case orderReadyForPickup.type: {
      const p = orderReadyForPickup.payload.parse(event.payload);
      if (p.fulfillment === 'pickup') await email(await orderOf(p.orderId), 'order_ready');
      return;
    }
    case orderStatusChanged.type: {
      const p = orderStatusChanged.payload.parse(event.payload);
      if (p.to === 'picked_up' || p.to === 'delivered') {
        const order = await orderOf(p.orderId);
        // Collected by the customer: they know.
        if (order.fulfillment === 'pickup') return;
        await email(order, p.to === 'picked_up' ? 'on_the_way' : 'delivered');
      } else if (p.to === 'rejected' || p.to === 'cancelled' || p.to === 'failed') {
        await email(await orderOf(p.orderId), 'order_problem', { type: p.to, reason: p.reason });
      }
      return;
    }
    case orderRejected.type: {
      const p = orderRejected.payload.parse(event.payload);
      if (!p.automatic) return;
      await addAlert(
        tx,
        {
          kind: 'order_missed',
          title: `Order #${p.number} was missed`,
          body: 'Nobody accepted it in time, so it was rejected automatically.',
          orderId: p.orderId,
          organizationId: p.organizationId,
          branchId: p.branchId,
        },
        now,
      );
      return;
    }
    case deliveryUnassignable.type: {
      const p = deliveryUnassignable.payload.parse(event.payload);
      const { number } = await orderOf(p.orderId);
      await addAlert(
        tx,
        {
          kind: 'no_courier',
          title: `No courier yet for order #${number}`,
          body: 'We’re still looking. You can also deliver it yourself.',
          orderId: p.orderId,
          deliveryId: p.deliveryId,
          organizationId: p.organizationId,
          branchId: p.branchId,
        },
        now,
        { body: `Still unassigned after ${p.attempts} offers. Assign a courier by hand.` },
      );
      return;
    }
    case deliveryFailed.type: {
      const p = deliveryFailed.payload.parse(event.payload);
      const { number } = await orderOf(p.orderId);
      const why = FAILURE_TEXT[p.reason] ?? FAILURE_TEXT.other!;
      const body = `Order #${number}: ${why}${p.note ? ` (${p.note})` : ''}.`;
      await addAlert(
        tx,
        {
          kind: 'delivery_failed',
          title: `Delivery of order #${number} failed`,
          body,
          orderId: p.orderId,
          deliveryId: p.deliveryId,
          organizationId: p.organizationId,
          branchId: p.branchId,
        },
        now,
        { body: `${p.courierName ?? 'No courier'} · ${body}` },
      );
      return;
    }
    default:
  }
}
