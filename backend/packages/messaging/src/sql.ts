/**
 * Minimal SQL surface the outbox and idempotency helpers need. A Prisma client satisfies it, so
 * these helpers work with any service's generated client without depending on it.
 */
export interface RawSqlClient {
  $queryRawUnsafe<T = unknown>(query: string, ...values: unknown[]): PromiseLike<T>;
  $executeRawUnsafe(query: string, ...values: unknown[]): PromiseLike<number>;
}

export interface TransactionalClient<Tx extends RawSqlClient = RawSqlClient> {
  $transaction<R>(fn: (tx: Tx) => Promise<R>): PromiseLike<R>;
}
