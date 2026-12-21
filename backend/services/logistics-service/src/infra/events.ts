import { getCorrelationId } from '@dishpatch/common';
import type { EventEnvelope } from '@dishpatch/contracts';
import { toOutboxRecord, type OutboxRelay } from '@dishpatch/messaging';
import type { Prisma } from '../generated/prisma/client.js';
import type { Db } from './db.js';

type Tx = Prisma.TransactionClient;

/**
 * Adds events to the outbox inside an existing transaction (use with the change that caused them).
 * Events without a correlation id inherit the current request's, so a flow can be traced across
 * services.
 */
export async function addToOutbox(tx: Tx, events: EventEnvelope[]): Promise<void> {
  await tx.outboxEvent.createMany({
    data: events.map((event) => {
      const record = toOutboxRecord({
        ...event,
        correlationId: event.correlationId ?? getCorrelationId(),
      });
      return { ...record, envelope: record.envelope as Prisma.InputJsonValue };
    }),
  });
}

export interface EventPublisher {
  /** Stores events in the outbox in their own transaction and wakes the relay. */
  publish(events: EventEnvelope[]): Promise<void>;
  /** Wakes the relay after a transaction that called addToOutbox() has committed. */
  notify(): void;
}

export function createEventPublisher(db: Db, relay: Pick<OutboxRelay, 'notify'>): EventPublisher {
  return {
    async publish(events) {
      await db.$transaction((tx) => addToOutbox(tx, events));
      relay.notify();
    },
    notify: () => relay.notify(),
  };
}
