import type { Logger } from '@dishpatch/common';
import {
  deliveryAssigned,
  deliveryCompleted,
  deliveryCreated,
  deliveryFailed,
  deliveryPickedUp,
  deliveryStatusChanged,
  deliveryUnassignable,
  etaUpdated,
  type EventEnvelope,
  type OrderStatus,
} from '@dishpatch/contracts';
import { handleOnce, type MessageBus } from '@dishpatch/messaging';
import type { Prisma } from '../generated/prisma/client.js';
import type { Db } from '../infra/db.js';
import type { OrderActor } from '../modules/orders/actors.js';
import type { OrdersService } from '../modules/orders/index.js';

const FAILURE_TEXT: Record<string, string> = {
  customer_unreachable: 'Couldn’t reach the customer',
  address_not_found: 'Couldn’t find the address',
  refused: 'The customer refused the order',
  unsafe: 'Unsafe to deliver',
  other: 'Delivery failed',
};

const courierActor = (name: string): OrderActor => ({
  kind: 'system',
  id: null,
  name: `${name} (courier)`,
});

interface Change {
  orderId: string;
  fields: Prisma.OrderUpdateInput;
  steps?: OrderStatus[];
  actor?: OrderActor;
  reason?: string | null;
}

/** How each delivery event shows on the order (logistics drives delivery orders' last steps). */
function changeFor(event: EventEnvelope): Change | null {
  switch (event.type) {
    case deliveryCreated.type: {
      const p = deliveryCreated.payload.parse(event.payload);
      return {
        orderId: p.orderId,
        fields: { deliveryStatus: 'pending_assignment', trackingToken: p.trackingToken ?? null },
      };
    }
    case deliveryStatusChanged.type: {
      const p = deliveryStatusChanged.payload.parse(event.payload);
      // Back to waiting for a courier: whoever had it doesn't any more.
      const cleared =
        p.to === 'pending_assignment'
          ? { courierName: null, courierPhone: null, courierVehicle: null, pickupEtaAt: null }
          : {};
      return { orderId: p.orderId, fields: { deliveryStatus: p.to, ...cleared } };
    }
    case deliveryAssigned.type: {
      const p = deliveryAssigned.payload.parse(event.payload);
      return {
        orderId: p.orderId,
        fields: {
          courierName: p.courierName,
          courierPhone: p.courierPhone,
          courierVehicle: p.vehicle,
          pickupEtaAt: p.pickupEtaAt ? new Date(p.pickupEtaAt) : null,
          dropoffEtaAt: p.dropoffEtaAt ? new Date(p.dropoffEtaAt) : null,
          deliveryUnassignable: false,
        },
      };
    }
    case deliveryUnassignable.type: {
      const p = deliveryUnassignable.payload.parse(event.payload);
      return { orderId: p.orderId, fields: { deliveryUnassignable: true } };
    }
    case etaUpdated.type: {
      const p = etaUpdated.payload.parse(event.payload);
      return {
        orderId: p.orderId,
        fields: {
          pickupEtaAt: p.pickupEtaAt ? new Date(p.pickupEtaAt) : null,
          dropoffEtaAt: p.dropoffEtaAt ? new Date(p.dropoffEtaAt) : null,
        },
      };
    }
    case deliveryPickedUp.type: {
      const p = deliveryPickedUp.payload.parse(event.payload);
      return {
        orderId: p.orderId,
        fields: { dropoffEtaAt: p.dropoffEtaAt ? new Date(p.dropoffEtaAt) : null },
        steps: ['ready_for_pickup', 'picked_up'],
        actor: courierActor(p.courierName),
      };
    }
    case deliveryCompleted.type: {
      const p = deliveryCompleted.payload.parse(event.payload);
      return {
        orderId: p.orderId,
        fields: {},
        steps: ['ready_for_pickup', 'picked_up', 'delivered'],
        actor: courierActor(p.courierName),
      };
    }
    case deliveryFailed.type: {
      const p = deliveryFailed.payload.parse(event.payload);
      return {
        orderId: p.orderId,
        fields: {},
        steps: ['ready_for_pickup', 'picked_up', 'failed'],
        actor: courierActor(p.courierName ?? 'Dishpatch'),
        reason: [FAILURE_TEXT[p.reason] ?? 'Delivery failed', p.note].filter(Boolean).join(': '),
      };
    }
    default:
      return null;
  }
}

/** Applies one delivery event to its order (once per event), then pushes it to open boards. */
export async function handleDeliveryEvent(
  db: Db,
  orders: OrdersService,
  logger: Logger,
  event: EventEnvelope,
): Promise<void> {
  const change = changeFor(event);
  if (!change) return;
  const handled = await handleOnce(db, 'order.deliveries', event.eventId, (tx) =>
    orders.applyDelivery(
      tx,
      change.orderId,
      change.fields,
      change.steps,
      change.actor,
      change.reason ?? null,
    ),
  );
  if (!handled.processed) return;
  if (!handled.result) {
    logger.warn(
      { orderId: change.orderId, type: event.type },
      'Delivery event for an unknown order',
    );
    return;
  }
  await orders.announce(handled.result.order);
}

/** Keeps delivery orders in step with logistics' deliveries. */
export async function subscribeToDeliveries(
  bus: MessageBus,
  db: Db,
  orders: OrdersService,
  logger: Logger,
) {
  await bus.subscribe({
    name: 'deliveries',
    bindings: [
      deliveryCreated.type,
      deliveryStatusChanged.type,
      deliveryAssigned.type,
      deliveryUnassignable.type,
      deliveryPickedUp.type,
      deliveryCompleted.type,
      deliveryFailed.type,
      etaUpdated.type,
    ],
    handler: (event: EventEnvelope) => handleDeliveryEvent(db, orders, logger, event),
  });
}
