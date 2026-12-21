import {
  createEvent,
  orderAccepted,
  orderCancelled,
  orderCreated,
  orderPrepTimeChanged,
  orderReadyForPickup,
  orderRejected,
  orderStatusChanged,
  type EventEnvelope,
  type Order,
  type OrderStatus,
} from '@dishpatch/contracts';
import { SERVICE } from '../../service.js';

const meta = (order: Order) => ({ producer: SERVICE, tenantId: order.organizationId });
const ref = (order: Order) => ({
  orderId: order.id,
  organizationId: order.organizationId,
  branchId: order.branchId,
  number: order.number,
});

export function createdEvent(order: Order): EventEnvelope {
  return createEvent(
    orderCreated,
    {
      ...ref(order),
      channel: order.channel,
      status: order.status,
      fulfillment: order.fulfillment,
      customer: order.customer,
      deliveryAddress: order.deliveryAddress,
      items: order.items.map((item) => ({
        itemId: item.itemId,
        name: item.name,
        quantity: item.quantity,
        lineTotalMinor: item.lineTotalMinor,
      })),
      currency: order.currency,
      subtotalMinor: order.subtotalMinor,
      totalMinor: order.totalMinor,
      prepTimeMinutes: order.prepTimeMinutes,
    },
    meta(order),
  );
}

/** order.status_changed, plus the specific event for the new status, if it has one. */
export function transitionEvents(
  order: Order,
  from: OrderStatus,
  reason: string | null,
  automatic = false,
): EventEnvelope[] {
  const events: EventEnvelope[] = [
    createEvent(orderStatusChanged, { ...ref(order), from, to: order.status, reason }, meta(order)),
  ];
  switch (order.status) {
    case 'accepted':
      events.push(
        createEvent(
          orderAccepted,
          {
            ...ref(order),
            fulfillment: order.fulfillment,
            prepTimeMinutes: order.prepTimeMinutes,
            readyAt: order.readyAt!,
          },
          meta(order),
        ),
      );
      break;
    case 'rejected':
      events.push(createEvent(orderRejected, { ...ref(order), reason, automatic }, meta(order)));
      break;
    case 'ready_for_pickup':
      events.push(
        createEvent(
          orderReadyForPickup,
          { ...ref(order), fulfillment: order.fulfillment },
          meta(order),
        ),
      );
      break;
    case 'cancelled':
      events.push(createEvent(orderCancelled, { ...ref(order), from, reason }, meta(order)));
      break;
    default:
  }
  return events;
}

export const prepTimeEvent = (order: Order) =>
  createEvent(
    orderPrepTimeChanged,
    { ...ref(order), prepTimeMinutes: order.prepTimeMinutes, readyAt: order.readyAt! },
    meta(order),
  );
