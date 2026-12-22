import type { Logger } from '@dishpatch/common';
import { deliveryCompleted, type EventEnvelope } from '@dishpatch/contracts';
import { handleOnce, type MessageBus } from '@dishpatch/messaging';
import type { Db } from '../infra/db.js';
import type { EventPublisher } from '../infra/events.js';
import type { Billing } from '../modules/billing/index.js';

export interface ConsumerDeps {
  bus: MessageBus;
  db: Db;
  logger: Logger;
  events: EventPublisher;
  billing: Billing;
}

/** Bills a completed delivery, once. */
export async function onDeliveryCompleted(
  { db, events, billing }: Pick<ConsumerDeps, 'db' | 'events' | 'billing'>,
  event: EventEnvelope,
): Promise<void> {
  const payload = deliveryCompleted.payload.parse(event.payload);
  const handled = await handleOnce(db, 'merchant.billing-usage', event.eventId, (tx) =>
    billing.recordUsage(tx, payload),
  );
  if (handled.processed) events.notify();
}

/** Registers this service's event consumers. Wrap handlers in handleOnce() for idempotency. */
export async function registerConsumers({ bus, logger, ...deps }: ConsumerDeps): Promise<void> {
  await bus.subscribe({
    name: 'billing-usage',
    bindings: [deliveryCompleted.type],
    handler: async (event) => {
      await onDeliveryCompleted(deps, event);
      logger.info({ eventId: event.eventId }, 'Delivery added to the usage ledger');
    },
  });
}
