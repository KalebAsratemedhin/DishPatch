import { createRedis } from '@dishpatch/cache';
import { createLogger, startServer } from '@dishpatch/common';
import { MessageBus, OutboxRelay } from '@dishpatch/messaging';
import { buildApp } from './app.js';
import { config, SERVICE } from './config.js';
import { registerConsumers } from './consumers/index.js';
import { createDb } from './infra/db.js';
import { createEventPublisher } from './infra/events.js';
import { createRedisLiveOrders } from './infra/live.js';
import { createMerchantClient } from './infra/merchant.js';
import { createDisabledOrderPayments, createStripeOrderPayments } from './infra/payments.js';
import { createOrdersService } from './modules/orders/index.js';

const logger = createLogger({
  service: SERVICE,
  level: config.LOG_LEVEL,
  pretty: config.NODE_ENV === 'development',
});

const db = createDb(config.DATABASE_URL);
const redis = createRedis(config.REDIS_URL, SERVICE);
redis.on('error', (err) => logger.warn({ err: err.message }, 'Redis error'));

const bus = new MessageBus({ url: config.RABBITMQ_URL, service: SERVICE, logger });
const relay = new OutboxRelay({ db, bus, logger });

const deps = {
  logger,
  internalToken: config.INTERNAL_API_TOKEN,
  db,
  events: createEventPublisher(db, relay),
  merchant: createMerchantClient({
    baseUrl: config.MERCHANT_SERVICE_URL,
    token: config.INTERNAL_API_TOKEN,
    redis,
  }),
  live: createRedisLiveOrders(redis, logger),
  payments: config.STRIPE_SECRET_KEY
    ? createStripeOrderPayments({
        secretKey: config.STRIPE_SECRET_KEY,
        webhookSecret: config.STRIPE_WEBHOOK_SECRET,
      })
    : createDisabledOrderPayments(),
  storefrontUrl: config.STOREFRONT_URL.replace(/\/$/, ''),
  devRoutes: config.NODE_ENV !== 'production',
  readinessChecks: {
    database: () => db.$queryRaw`SELECT 1`,
    redis: () => redis.ping(),
    rabbitmq: () => bus.check(),
  },
};
const orders = createOrdersService(deps);
const app = buildApp(deps, orders);

await registerConsumers({ bus, db, logger, events: deps.events, orders });
await bus.start();
relay.start();

// Orders nobody accepted in time are rejected (every instance may run this; updates are guarded).
const sweep = setInterval(() => {
  orders
    .expireUnaccepted()
    .then((count) => count && logger.info({ count }, 'Rejected orders not accepted in time'))
    .catch((err: unknown) => logger.warn({ err }, 'Order timeout sweep failed'));
  orders.sweepPayments().catch((err: unknown) => logger.warn({ err }, 'Payment sweep failed'));
}, config.ORDER_TIMEOUT_SWEEP_SECONDS * 1000);

startServer(app, {
  port: config.PORT,
  logger,
  onShutdown: [
    () => clearInterval(sweep),
    () => relay.stop(),
    () => bus.close(),
    () => redis.quit(),
    () => db.$disconnect(),
  ],
});
