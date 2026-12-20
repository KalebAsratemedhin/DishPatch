import { createRedis } from '@dishpatch/cache';
import { createLogger, startServer } from '@dishpatch/common';
import { MessageBus, OutboxRelay } from '@dishpatch/messaging';
import { buildApp } from './app.js';
import { config, SERVICE } from './config.js';
import { registerConsumers } from './consumers/index.js';
import { createDb } from './infra/db.js';
import { createEventPublisher } from './infra/events.js';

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

await registerConsumers({ bus, db, logger });
await bus.start();
relay.start();

const app = buildApp({
  logger,
  internalToken: config.INTERNAL_API_TOKEN,
  events: createEventPublisher(db, relay),
  devRoutes: config.NODE_ENV !== 'production',
  readinessChecks: {
    database: () => db.$queryRaw`SELECT 1`,
    redis: () => redis.ping(),
    rabbitmq: () => bus.check(),
  },
});

startServer(app, {
  port: config.PORT,
  logger,
  onShutdown: [() => relay.stop(), () => bus.close(), () => redis.quit(), () => db.$disconnect()],
});
