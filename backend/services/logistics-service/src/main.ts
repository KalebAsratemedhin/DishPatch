import { createRedis } from '@dishpatch/cache';
import { createLogger, startServer } from '@dishpatch/common';
import { MessageBus, OutboxRelay } from '@dishpatch/messaging';
import { buildApp } from './app.js';
import { config, SERVICE } from './config.js';
import { registerConsumers } from './consumers/index.js';
import { createDb } from './infra/db.js';
import { createCloudinaryDocuments, parseCloudinaryUrl } from './infra/documents.js';
import { createEventPublisher } from './infra/events.js';
import { createWorkforce } from './modules/workforce/index.js';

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

const events = createEventPublisher(db, relay);
const documents = createCloudinaryDocuments(parseCloudinaryUrl(config.CLOUDINARY_URL));
if (!documents.enabled) {
  logger.warn('CLOUDINARY_URL is not set: couriers can’t upload documents');
}
const workforce = createWorkforce({ db, events, documents, logger });

const app = buildApp(
  {
    logger,
    internalToken: config.INTERNAL_API_TOKEN,
    events,
    db,
    documents,
    devRoutes: config.NODE_ENV !== 'production',
    readinessChecks: {
      database: () => db.$queryRaw`SELECT 1`,
      redis: () => redis.ping(),
      rabbitmq: () => bus.check(),
    },
  },
  workforce,
);

// Clocks out forgotten shifts and marks no-shows. Free instances sleep when idle; the sweep
// catches up when they wake.
const sweeper = setInterval(() => {
  workforce.shifts.sweep().then(
    (done) => {
      if (done.clockedOut || done.noShows) logger.info(done, 'Shift sweep');
    },
    (err: unknown) => logger.warn({ err }, 'Shift sweep failed'),
  );
}, 60_000);
sweeper.unref();

startServer(app, {
  port: config.PORT,
  logger,
  onShutdown: [
    () => clearInterval(sweeper),
    () => relay.stop(),
    () => bus.close(),
    () => redis.quit(),
    () => db.$disconnect(),
  ],
});
