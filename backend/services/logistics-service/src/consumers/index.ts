import type { Logger } from '@dishpatch/common';
import {
  orderAccepted,
  orderCancelled,
  orderPrepTimeChanged,
  orderReadyForPickup,
  orderStatusChanged,
  ratingSubmitted,
  type EventEnvelope,
} from '@dishpatch/contracts';
import { handleOnce, type MessageBus } from '@dishpatch/messaging';
import type { Prisma } from '../generated/prisma/client.js';
import type { Db } from '../infra/db.js';
import type { EventPublisher } from '../infra/events.js';
import { addToOutbox } from '../infra/events.js';
import type { Dispatch } from '../modules/dispatch/index.js';

export interface ConsumerDeps {
  bus: MessageBus;
  db: Db;
  logger: Logger;
  events: EventPublisher;
  dispatch: Dispatch;
}

/** Registers this service's event consumers. Wrap handlers in handleOnce() for idempotency. */
export async function registerConsumers({
  bus,
  db,
  logger,
  events,
  dispatch,
}: ConsumerDeps): Promise<void> {
  /** Runs a handler once per event, with its events in the same transaction. */
  async function once(
    consumer: string,
    event: EventEnvelope,
    fn: (tx: Prisma.TransactionClient) => Promise<EventEnvelope[]>,
  ) {
    const handled = await handleOnce(db, consumer, event.eventId, async (tx) => {
      const out = await fn(tx);
      if (out.length > 0) await addToOutbox(tx, out);
      return out;
    });
    if (handled.processed && handled.result.length > 0) {
      events.notify();
      await dispatch.announce(handled.result);
    }
    dispatch.kick();
  }

  await bus.subscribe({
    name: 'order-accepted',
    bindings: [orderAccepted.type],
    handler: async (event) => {
      const payload = orderAccepted.payload.parse(event.payload);
      if (payload.fulfillment !== 'delivery') return;
      // The restaurant's place, before the transaction (throws while merchant is down: retried).
      const branch = await dispatch.branchFor(payload);
      await once('logistics.order-accepted', event, (tx) =>
        dispatch.createFromOrder(tx, payload, branch),
      );
      logger.info({ orderId: payload.orderId }, 'Delivery created');
    },
  });

  await bus.subscribe({
    name: 'order-timing',
    bindings: [orderReadyForPickup.type, orderPrepTimeChanged.type],
    handler: async (event) => {
      const { orderId, readyAt } =
        event.type === orderReadyForPickup.type
          ? {
              orderId: orderReadyForPickup.payload.parse(event.payload).orderId,
              readyAt: new Date(event.occurredAt),
            }
          : (({ orderId: id, readyAt: at }) => ({ orderId: id, readyAt: new Date(at) }))(
              orderPrepTimeChanged.payload.parse(event.payload),
            );
      await once('logistics.order-timing', event, (tx) =>
        dispatch.onReadyTime(tx, orderId, readyAt),
      );
    },
  });

  await bus.subscribe({
    name: 'courier-ratings',
    bindings: [ratingSubmitted.type],
    handler: async (event) => {
      const { orderId, courierRating, at } = ratingSubmitted.payload.parse(event.payload);
      if (courierRating === null) return;
      await handleOnce(db, 'logistics.courier-ratings', event.eventId, (tx) =>
        dispatch.onCourierRated(tx, orderId, courierRating, new Date(at)),
      );
    },
  });

  await bus.subscribe({
    name: 'order-ended',
    bindings: [orderCancelled.type, orderStatusChanged.type],
    handler: async (event) => {
      if (event.type === orderCancelled.type) {
        const p = orderCancelled.payload.parse(event.payload);
        await once('logistics.order-ended', event, (tx) =>
          dispatch.cancelForOrder(tx, p.orderId, p.reason ?? 'The order was cancelled'),
        );
        return;
      }
      // The restaurant marked it picked up or delivered itself while no courier had it.
      const p = orderStatusChanged.payload.parse(event.payload);
      if (p.to !== 'picked_up' && p.to !== 'delivered') return;
      await once('logistics.order-ended', event, (tx) =>
        dispatch.cancelForOrder(tx, p.orderId, 'The restaurant handled this delivery', {
          onlyUnassigned: true,
        }),
      );
    },
  });
}
