import type { Logger } from '@dishpatch/common';
import { handleOnce, type MessageBus } from '@dishpatch/messaging';
import type { Db } from '../infra/db.js';

export interface ConsumerDeps {
  bus: MessageBus;
  db: Db;
  logger: Logger;
}

const ALL_EVENTS = 'insights.all-events';

/**
 * insights-service listens to every domain event (routing key '#'). For now it records and logs
 * them; the notifications and analytics modules will hang their handlers off this stream.
 */
export async function registerConsumers({ bus, db, logger }: ConsumerDeps): Promise<void> {
  await bus.subscribe({
    name: 'all-events',
    bindings: ['#'],
    handler: async (event) => {
      const outcome = await handleOnce(db, ALL_EVENTS, event.eventId, async () => undefined);
      if (!outcome.processed) {
        logger.debug({ eventId: event.eventId }, 'Duplicate event skipped');
        return;
      }
      logger.info(
        {
          eventId: event.eventId,
          type: event.type,
          producer: event.producer,
          payload: event.payload,
        },
        'Event received',
      );
    },
  });
}
