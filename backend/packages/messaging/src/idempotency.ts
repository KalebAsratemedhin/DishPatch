import type { RawSqlClient, TransactionalClient } from './sql.js';

export type HandledOnce<R> = { processed: true; result: R } | { processed: false };

/**
 * Runs `fn` at most once per (consumer, eventId), in one transaction with a row in
 * `processed_events`. A redelivered event is skipped; if `fn` throws, nothing is recorded and the
 * event can be retried.
 */
export async function handleOnce<Tx extends RawSqlClient, R>(
  db: TransactionalClient<Tx>,
  consumer: string,
  eventId: string,
  fn: (tx: Tx) => Promise<R>,
): Promise<HandledOnce<R>> {
  return db.$transaction(async (tx): Promise<HandledOnce<R>> => {
    const inserted = await tx.$executeRawUnsafe(
      `INSERT INTO processed_events (consumer, event_id) VALUES ($1, $2::uuid)
       ON CONFLICT DO NOTHING`,
      consumer,
      eventId,
    );
    if (inserted === 0) return { processed: false };
    return { processed: true, result: await fn(tx) };
  });
}
