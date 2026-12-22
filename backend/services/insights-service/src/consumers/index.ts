import type { Logger } from '@dishpatch/common';
import type { EventEnvelope } from '@dishpatch/contracts';
import { handleOnce, type MessageBus } from '@dishpatch/messaging';
import type { Db } from '../infra/db.js';
import type { Analytics } from '../modules/analytics/index.js';
import type { Notifications } from '../modules/notifications/index.js';

export interface ConsumerDeps {
  bus: MessageBus;
  db: Db;
  logger: Logger;
  notifications: Notifications;
  analytics: Analytics;
  /** Log whole events (development only: they hold customers' details and tracking links). */
  logPayloads?: boolean;
}

const ALL_EVENTS = 'insights.all-events';

/** Handles one event, once, for notifications. */
export async function handleEvent(
  { db, logger, notifications, logPayloads }: Omit<ConsumerDeps, 'bus' | 'analytics'>,
  event: EventEnvelope,
): Promise<void> {
  const outcome = await handleOnce(db, ALL_EVENTS, event.eventId, (tx) =>
    notifications.onEvent(tx, event),
  );
  if (!outcome.processed) {
    logger.debug({ eventId: event.eventId }, 'Duplicate event skipped');
    return;
  }
  notifications.kick();
  logger.info(
    {
      eventId: event.eventId,
      type: event.type,
      producer: event.producer,
      ...(logPayloads ? { payload: event.payload } : {}),
    },
    'Event received',
  );
}

/** insights-service listens to every domain event (routing key '#'). */
export async function registerConsumers({ bus, analytics, ...deps }: ConsumerDeps): Promise<void> {
  await bus.subscribe({
    name: 'all-events',
    bindings: ['#'],
    handler: (event) => handleEvent(deps, event),
  });
  // Its own queue: trouble with one doesn't hold up the other.
  await bus.subscribe({
    name: 'analytics',
    bindings: analytics.events,
    handler: (event) => analytics.handle(event),
  });
}
