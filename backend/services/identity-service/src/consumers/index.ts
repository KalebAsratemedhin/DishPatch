import type { Logger } from '@dishpatch/common';
import { courierActivated } from '@dishpatch/contracts';
import type { MessageBus } from '@dishpatch/messaging';
import type { Db } from '../infra/db.js';
import { onCourierActivated } from './couriers.js';

export interface ConsumerDeps {
  bus: MessageBus;
  db: Db;
  logger: Logger;
}

/** Registers this service's event consumers. Wrap handlers in handleOnce() for idempotency. */
export async function registerConsumers({ bus, db, logger }: ConsumerDeps): Promise<void> {
  await bus.subscribe({
    name: 'courier-activated',
    bindings: [courierActivated.type],
    handler: async (event) => {
      if (await onCourierActivated(db, event)) {
        logger.info({ eventId: event.eventId }, 'Granted the courier role');
      }
    },
  });
}
