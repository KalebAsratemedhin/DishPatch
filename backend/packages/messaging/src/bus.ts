import { runWithContext, type Logger } from '@dishpatch/common';
import { EVENTS_EXCHANGE, HEADERS, parseEnvelope, type EventEnvelope } from '@dishpatch/contracts';
import {
  connect,
  type Channel,
  type ChannelModel,
  type ConfirmChannel,
  type ConsumeMessage,
  type RecoveringChannelModel,
} from 'amqplib';

export interface Subscription {
  /** Queue name suffix: queues are `<service>.<name>`, `.retry` and `.dlq`. */
  name: string;
  /** Routing-key patterns to bind, e.g. ['order.accepted'] or ['#'] for everything. */
  bindings: string[];
  handler: (event: EventEnvelope) => Promise<void>;
  /** Attempts before a message goes to the dead-letter queue. Default 5. */
  maxAttempts?: number;
  /** Delay before a failed message is retried. Default 10 s. */
  retryDelayMs?: number;
}

export interface MessageBusOptions {
  url: string;
  /** Service name: prefixes queue names and identifies the connection in the broker UI. */
  service: string;
  logger: Logger;
  /** Unacked messages per consumer. Default 10. */
  prefetch?: number;
}

const ATTEMPTS_HEADER = 'x-attempts';

function encode(value: unknown): Buffer {
  return Buffer.from(JSON.stringify(value));
}

/**
 * One RabbitMQ connection per service (free CloudAMQP plans allow few connections) with two
 * channels: a confirm channel for publishing and one for consuming. Reconnects automatically and
 * re-declares topology and consumers after every reconnect.
 */
export class MessageBus {
  private connection?: RecoveringChannelModel;
  private publishChannel?: ConfirmChannel;
  private consumeChannel?: Channel;
  private readonly subscriptions: Subscription[] = [];
  private connected = false;
  private closing = false;

  constructor(private readonly options: MessageBusOptions) {}

  get isConnected(): boolean {
    return this.connected;
  }

  /** Connects in the background; the service keeps running while the broker is unreachable. */
  async start(): Promise<void> {
    const { url, service, logger } = this.options;
    this.connection = await connect(url, {
      clientProperties: { connection_name: service },
      recovery: {
        initialDelay: 500,
        maxDelay: 30_000,
        maxRetries: Infinity,
        waitForConnect: false,
        setup: (model: ChannelModel) => this.setup(model),
      },
    });

    this.connection.on('connect', () => {
      this.connected = true;
      logger.info('Connected to RabbitMQ');
    });
    this.connection.on('disconnect', (err: Error) => {
      this.connected = false;
      if (!this.closing)
        logger.warn({ err: err.message }, 'Disconnected from RabbitMQ, reconnecting');
    });
    this.connection.on('connect-failed', (err: Error) => {
      logger.warn({ err: err.message }, 'RabbitMQ connection attempt failed');
    });
    // Required: without an error listener the process would exit on connection errors.
    this.connection.on('error', (err: Error) => {
      logger.warn({ err: err.message }, 'RabbitMQ connection error');
    });
  }

  /** Resolves once connected (useful in tests and scripts). */
  async waitForConnection(): Promise<void> {
    if (!this.connection) throw new Error('MessageBus not started');
    await this.connection.waitForConnect();
  }

  /** Registers a consumer. Registered consumers are (re)started on every connection. */
  async subscribe(subscription: Subscription): Promise<void> {
    this.subscriptions.push(subscription);
    if (this.consumeChannel) await this.startConsumer(this.consumeChannel, subscription);
  }

  /** Publishes an event and waits for the broker to confirm it was stored. */
  async publish(event: EventEnvelope): Promise<void> {
    const channel = this.publishChannel;
    if (!channel || !this.connected) throw new Error('RabbitMQ is not connected');

    await new Promise<void>((resolve, reject) => {
      channel.publish(
        EVENTS_EXCHANGE,
        event.type,
        encode(event),
        {
          persistent: true,
          contentType: 'application/json',
          messageId: event.eventId,
          type: event.type,
          timestamp: Math.floor(Date.parse(event.occurredAt) / 1000),
          appId: event.producer,
          headers: event.correlationId ? { [HEADERS.correlationId]: event.correlationId } : {},
        },
        (err: unknown) =>
          err ? reject(err instanceof Error ? err : new Error(String(err))) : resolve(),
      );
    });
  }

  /** Readiness check. */
  async check(): Promise<void> {
    if (!this.connected) throw new Error('RabbitMQ is not connected');
  }

  async close(): Promise<void> {
    this.closing = true;
    this.connected = false;
    await this.connection?.close().catch(() => undefined);
  }

  private async setup(model: ChannelModel): Promise<void> {
    const publishChannel = await model.createConfirmChannel();
    const consumeChannel = await model.createChannel();
    await consumeChannel.prefetch(this.options.prefetch ?? 10);
    await publishChannel.assertExchange(EVENTS_EXCHANGE, 'topic', { durable: true });

    for (const subscription of this.subscriptions) {
      await this.startConsumer(consumeChannel, subscription);
    }

    this.publishChannel = publishChannel;
    this.consumeChannel = consumeChannel;
    this.connected = true;
  }

  private queueNames(subscription: Subscription) {
    const queue = `${this.options.service}.${subscription.name}`;
    return { queue, retry: `${queue}.retry`, dlq: `${queue}.dlq` };
  }

  private async startConsumer(channel: Channel, subscription: Subscription): Promise<void> {
    const { queue, retry, dlq } = this.queueNames(subscription);

    await channel.assertQueue(queue, { durable: true });
    // Failed messages wait here, then expire back into the main queue via the default exchange.
    await channel.assertQueue(retry, {
      durable: true,
      arguments: {
        'x-message-ttl': subscription.retryDelayMs ?? 10_000,
        'x-dead-letter-exchange': '',
        'x-dead-letter-routing-key': queue,
      },
    });
    await channel.assertQueue(dlq, { durable: true });
    for (const pattern of subscription.bindings) {
      await channel.bindQueue(queue, EVENTS_EXCHANGE, pattern);
    }

    await channel.consume(queue, (message) => {
      if (message) void this.handleMessage(channel, subscription, message);
    });
    this.options.logger.info({ queue, bindings: subscription.bindings }, 'Consuming');
  }

  private async handleMessage(
    channel: Channel,
    subscription: Subscription,
    message: ConsumeMessage,
  ): Promise<void> {
    const { logger } = this.options;
    const { retry, dlq } = this.queueNames(subscription);
    const attempts = Number(message.properties.headers?.[ATTEMPTS_HEADER] ?? 0) + 1;
    const maxAttempts = subscription.maxAttempts ?? 5;

    let event: EventEnvelope;
    try {
      event = parseEnvelope(JSON.parse(message.content.toString()));
    } catch (err) {
      logger.error({ err, queue: dlq }, 'Malformed message, moving to dead-letter queue');
      await this.forward(dlq, message, { 'x-error': 'malformed message' });
      channel.ack(message);
      return;
    }

    const correlationId = event.correlationId ?? event.eventId;
    await runWithContext({ correlationId }, async () => {
      try {
        await subscription.handler(event);
        channel.ack(message);
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        const target = attempts < maxAttempts ? retry : dlq;
        logger.warn(
          { err, eventId: event.eventId, type: event.type, attempts, target },
          'Event handler failed',
        );
        try {
          await this.forward(target, message, {
            [ATTEMPTS_HEADER]: attempts,
            'x-last-error': reason,
          });
          channel.ack(message);
        } catch (forwardErr) {
          // Could not park the message: let RabbitMQ redeliver it.
          logger.error({ err: forwardErr }, 'Could not forward failed message, requeueing');
          channel.nack(message, false, true);
        }
      }
    });
  }

  /** Copies a message to a queue (retry / DLQ) with extra headers, waiting for the confirm. */
  private async forward(
    queue: string,
    message: ConsumeMessage,
    headers: Record<string, unknown>,
  ): Promise<void> {
    const channel = this.publishChannel;
    if (!channel) throw new Error('RabbitMQ is not connected');
    await new Promise<void>((resolve, reject) => {
      channel.sendToQueue(
        queue,
        message.content,
        { ...message.properties, headers: { ...message.properties.headers, ...headers } },
        (err: unknown) =>
          err ? reject(err instanceof Error ? err : new Error(String(err))) : resolve(),
      );
    });
  }
}
