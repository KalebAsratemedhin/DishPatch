import { randomUUID } from 'node:crypto';
import { createLogger } from '@dishpatch/common';
import { createEvent, systemPing, type EventEnvelope } from '@dishpatch/contracts';
import { connect, type ChannelModel } from 'amqplib';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { handleOnce, MessageBus, OutboxRelay, toOutboxRecord } from '../src/index.js';
import type { RawSqlClient, TransactionalClient } from '../src/index.js';

// Integration tests: run when RabbitMQ and Postgres are available (CI and local docker compose).
const rabbitUrl = process.env.RABBITMQ_URL;
const databaseUrl = process.env.DATABASE_URL;

const logger = createLogger({ service: 'messaging-test', level: 'silent' });

async function waitFor(condition: () => boolean | Promise<boolean>, timeoutMs = 10_000) {
  const start = Date.now();
  while (!(await condition())) {
    if (Date.now() - start > timeoutMs) throw new Error('Timed out waiting for condition');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** Adapts a single pg connection to the Prisma-like interface the helpers use. */
function pgSql(client: pg.Client): RawSqlClient & TransactionalClient {
  const sql: RawSqlClient & TransactionalClient = {
    $queryRawUnsafe: async <T>(query: string, ...values: unknown[]) =>
      (await client.query(query, values)).rows as T,
    $executeRawUnsafe: async (query: string, ...values: unknown[]) =>
      (await client.query(query, values)).rowCount ?? 0,
    $transaction: async <R>(fn: (tx: RawSqlClient) => Promise<R>) => {
      await client.query('BEGIN');
      try {
        const result = await fn(sql);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
    },
  };
  return sql;
}

describe.skipIf(!rabbitUrl || !databaseUrl)('messaging (integration)', () => {
  const service = `test-${randomUUID().slice(0, 8)}`;
  const schema = `messaging_test_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const client = new pg.Client({ connectionString: databaseUrl });
  const sql = pgSql(client);
  const bus = new MessageBus({ url: rabbitUrl ?? '', service, logger });
  let admin: ChannelModel;

  beforeAll(async () => {
    await client.connect();
    await client.query(`CREATE SCHEMA ${schema}`);
    await client.query(`SET search_path TO ${schema}`);
    // Same tables the service Prisma schemas define.
    await client.query(`
      CREATE TABLE outbox_events (
        id uuid PRIMARY KEY,
        event_type text NOT NULL,
        envelope jsonb NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        published_at timestamptz,
        attempts integer NOT NULL DEFAULT 0,
        last_error text
      );
      CREATE TABLE processed_events (
        consumer text NOT NULL,
        event_id uuid NOT NULL,
        processed_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (consumer, event_id)
      );`);

    admin = await connect(rabbitUrl ?? '');
    await bus.start();
    await bus.waitForConnection();
  });

  afterAll(async () => {
    const channel = await admin.createChannel();
    for (const name of ['ping', 'retry', 'dead']) {
      for (const suffix of ['', '.retry', '.dlq']) {
        await channel.deleteQueue(`${service}.${name}${suffix}`).catch(() => undefined);
      }
    }
    await admin.close();
    await bus.close();
    await client.query(`DROP SCHEMA ${schema} CASCADE`);
    await client.end();
  });

  async function enqueue(message: string): Promise<EventEnvelope> {
    const event = createEvent(systemPing, { message }, { producer: service });
    const record = toOutboxRecord(event);
    await client.query('INSERT INTO outbox_events (id, event_type, envelope) VALUES ($1, $2, $3)', [
      record.id,
      record.eventType,
      JSON.stringify(record.envelope),
    ]);
    return event;
  }

  it('publishes outbox events and delivers them to subscribers', async () => {
    const received: EventEnvelope[] = [];
    await bus.subscribe({
      name: 'ping',
      bindings: ['system.ping'],
      handler: async (event) => {
        if ((event.payload as { message: string }).message === 'deliver-me') received.push(event);
      },
    });

    const event = await enqueue('deliver-me');
    const relay = new OutboxRelay({ db: sql, bus, logger });
    expect(await relay.flush()).toBeGreaterThanOrEqual(1);

    await waitFor(() => received.length === 1);
    expect(received[0]).toEqual(event);

    const { rows } = await client.query('SELECT published_at FROM outbox_events WHERE id = $1', [
      event.eventId,
    ]);
    expect(rows[0].published_at).not.toBeNull();
  });

  it('retries a failed handler after the retry delay', async () => {
    let calls = 0;
    await bus.subscribe({
      name: 'retry',
      bindings: ['system.ping'],
      retryDelayMs: 200,
      handler: async (event) => {
        if ((event.payload as { message: string }).message !== 'retry-me') return;
        calls += 1;
        if (calls === 1) throw new Error('first attempt fails');
      },
    });

    await bus.publish(createEvent(systemPing, { message: 'retry-me' }, { producer: service }));
    await waitFor(() => calls === 2);
  });

  it('moves a message to the dead-letter queue after max attempts', async () => {
    await bus.subscribe({
      name: 'dead',
      bindings: ['system.ping'],
      maxAttempts: 2,
      retryDelayMs: 100,
      handler: async (event) => {
        if ((event.payload as { message: string }).message === 'poison')
          throw new Error('always fails');
      },
    });

    await bus.publish(createEvent(systemPing, { message: 'poison' }, { producer: service }));
    const channel = await admin.createChannel();
    await waitFor(async () => (await channel.checkQueue(`${service}.dead.dlq`)).messageCount === 1);
    await channel.close();
  });

  it('handles an event only once per consumer', async () => {
    const eventId = randomUUID();
    let runs = 0;
    const first = await handleOnce(sql, 'consumer-a', eventId, async () => ++runs);
    const second = await handleOnce(sql, 'consumer-a', eventId, async () => ++runs);
    const otherConsumer = await handleOnce(sql, 'consumer-b', eventId, async () => ++runs);

    expect(first).toEqual({ processed: true, result: 1 });
    expect(second).toEqual({ processed: false });
    expect(otherConsumer).toEqual({ processed: true, result: 2 });
  });

  it('does not record an event whose handler failed', async () => {
    const eventId = randomUUID();
    await expect(
      handleOnce(sql, 'consumer-a', eventId, async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await handleOnce(sql, 'consumer-a', eventId, async () => 'ok')).toEqual({
      processed: true,
      result: 'ok',
    });
  });
});
