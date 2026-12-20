import type { Logger } from '@dishpatch/common';
import type { MessageBus } from '@dishpatch/messaging';
import type { Db } from '../infra/db.js';

export interface ConsumerDeps {
  bus: MessageBus;
  db: Db;
  logger: Logger;
}

/** Registers this service's event consumers. Wrap handlers in handleOnce() for idempotency. */
export async function registerConsumers(_deps: ConsumerDeps): Promise<void> {
  // No consumers yet.
}
