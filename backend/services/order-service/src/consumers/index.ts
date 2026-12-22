import type { Logger } from '@dishpatch/common';
import { customerDeleted, type EventEnvelope } from '@dishpatch/contracts';
import { handleOnce, type MessageBus } from '@dishpatch/messaging';
import type { Db } from '../infra/db.js';
import type { EventPublisher } from '../infra/events.js';
import type { OrdersService } from '../modules/orders/index.js';
import { createReviewsService } from '../modules/reviews/index.js';
import { subscribeToDeliveries } from './deliveries.js';

export interface ConsumerDeps {
  bus: MessageBus;
  db: Db;
  logger: Logger;
  events: EventPublisher;
  orders: OrdersService;
}

/** Registers this service's event consumers. Wrap handlers in handleOnce() for idempotency. */
export async function registerConsumers({
  bus,
  db,
  logger,
  events,
  orders,
}: ConsumerDeps): Promise<void> {
  const reviews = createReviewsService({ db, events });

  await bus.subscribe({
    name: 'customer-deleted',
    bindings: [customerDeleted.type],
    handler: async (event: EventEnvelope) => {
      const { customerId } = customerDeleted.payload.parse(event.payload);
      // Updates are idempotent anyway; handleOnce just skips redeliveries.
      await handleOnce(db, 'order.customer-deleted', event.eventId, async () => {
        await reviews.forgetCustomer(customerId);
      });
      logger.info({ customerId }, 'Unlinked a closed customer account from its orders');
    },
  });

  await subscribeToDeliveries(bus, db, orders, logger);
}
