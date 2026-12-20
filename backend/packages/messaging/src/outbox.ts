import type { Logger } from '@dishpatch/common';
import type { EventEnvelope } from '@dishpatch/contracts';
import type { MessageBus } from './bus.js';
import type { RawSqlClient, TransactionalClient } from './sql.js';

/**
 * Data for a row in the `outbox_events` table (the `OutboxEvent` Prisma model every service
 * schema includes). Write it in the same transaction as the change that produced the event.
 */
export function toOutboxRecord(event: EventEnvelope) {
  return {
    id: event.eventId,
    eventType: event.type,
    envelope: event as unknown as object,
  };
}

export interface OutboxRelayOptions {
  db: RawSqlClient & TransactionalClient;
  bus: MessageBus;
  logger: Logger;
  /** How often to look for unpublished events. Default 1 s. */
  intervalMs?: number;
  batchSize?: number;
  /** Published rows are deleted after this many days (keeps the free Neon storage small). */
  retentionDays?: number;
}

interface OutboxRow {
  id: string;
  envelope: EventEnvelope;
}

const CLEANUP_EVERY_MS = 60 * 60 * 1000;

/**
 * Publishes events from the outbox table to RabbitMQ. Rows are claimed with
 * FOR UPDATE SKIP LOCKED so several instances could run safely.
 */
export class OutboxRelay {
  private timer?: NodeJS.Timeout;
  private running = false;
  private rerun = false;
  private stopped = true;
  private lastCleanup = 0;

  constructor(private readonly options: OutboxRelayOptions) {}

  start(): void {
    this.stopped = false;
    this.schedule(0);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    while (this.running) await new Promise((resolve) => setTimeout(resolve, 25));
  }

  /** Publish soon instead of waiting for the next poll (call after committing new events). */
  notify(): void {
    if (this.running) this.rerun = true;
    else this.schedule(0);
  }

  /** Publishes all pending events once. Returns how many were published. */
  async flush(): Promise<number> {
    const { db, bus, logger } = this.options;
    const batchSize = this.options.batchSize ?? 50;
    let total = 0;

    while (bus.isConnected) {
      const published = await db.$transaction(async (tx) => {
        const rows = await tx.$queryRawUnsafe<OutboxRow[]>(
          `SELECT id, envelope FROM outbox_events
           WHERE published_at IS NULL
           ORDER BY created_at
           LIMIT $1
           FOR UPDATE SKIP LOCKED`,
          batchSize,
        );

        const done: string[] = [];
        for (const row of rows) {
          try {
            await bus.publish(row.envelope);
            done.push(row.id);
          } catch (err) {
            const reason = err instanceof Error ? err.message : String(err);
            logger.warn({ err: reason, eventId: row.id }, 'Outbox publish failed, will retry');
            await tx.$executeRawUnsafe(
              `UPDATE outbox_events SET attempts = attempts + 1, last_error = $2 WHERE id = $1::uuid`,
              row.id,
              reason,
            );
            break; // Keep ordering: stop at the first failure.
          }
        }
        if (done.length > 0) {
          await tx.$executeRawUnsafe(
            `UPDATE outbox_events SET published_at = now() WHERE id = ANY($1::uuid[])`,
            done,
          );
        }
        return {
          published: done.length,
          full: rows.length === batchSize && done.length === rows.length,
        };
      });

      total += published.published;
      if (!published.full) break;
    }
    return total;
  }

  private schedule(delay: number): void {
    if (this.stopped) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.tick(), delay);
  }

  private async tick(): Promise<void> {
    const { logger } = this.options;
    this.running = true;
    try {
      const count = await this.flush();
      if (count > 0) logger.debug({ count }, 'Published outbox events');
      await this.cleanup();
    } catch (err) {
      logger.error({ err }, 'Outbox relay failed');
    } finally {
      this.running = false;
    }

    const again = this.rerun;
    this.rerun = false;
    this.schedule(again ? 0 : (this.options.intervalMs ?? 1_000));
  }

  private async cleanup(): Promise<void> {
    if (Date.now() - this.lastCleanup < CLEANUP_EVERY_MS) return;
    this.lastCleanup = Date.now();
    const days = this.options.retentionDays ?? 7;
    await this.options.db.$executeRawUnsafe(
      `DELETE FROM outbox_events WHERE published_at < now() - make_interval(days => $1)`,
      days,
    );
  }
}
