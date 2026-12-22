import { createRedis } from '@dishpatch/cache';
import { createLogger, startServer } from '@dishpatch/common';
import { MessageBus, OutboxRelay } from '@dishpatch/messaging';
import { buildApp } from './app.js';
import { config, SERVICE } from './config.js';
import { registerConsumers } from './consumers/index.js';
import { createDb } from './infra/db.js';
import { createCloudinaryDocuments, parseCloudinaryUrl } from './infra/documents.js';
import { createEventPublisher } from './infra/events.js';
import { createRedisLiveDeliveries } from './infra/live.js';
import { createRedisLocations, createRedisLocks } from './infra/locations.js';
import { createMerchantClient } from './infra/merchant.js';
import { createOsrmRouting, noRouting } from './infra/routing.js';
import { createDispatch } from './modules/dispatch/index.js';
import { createTracking } from './modules/tracking/index.js';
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

const events = createEventPublisher(db, relay);
const documents = createCloudinaryDocuments(parseCloudinaryUrl(config.CLOUDINARY_URL));
if (!documents.enabled) {
  logger.warn('CLOUDINARY_URL is not set: couriers can’t upload documents');
}
const locations = createRedisLocations(redis);
const live = createRedisLiveDeliveries(redis, logger);
const dispatch = createDispatch({
  db,
  events,
  documents,
  logger,
  locations,
  locks: createRedisLocks(redis),
  live,
  merchant: createMerchantClient({
    baseUrl: config.MERCHANT_SERVICE_URL,
    token: config.INTERNAL_API_TOKEN,
    redis,
  }),
  routing:
    config.OSRM_URL === 'off'
      ? noRouting
      : createOsrmRouting({
          baseUrl: config.OSRM_URL,
          redis,
          logger,
          userAgent: 'Dishpatch logistics-service',
        }),
});
const tracking = createTracking({ db, dispatch, live, locations, logger });
const workforce = createWorkforce({ db, events, documents, logger, dispatch });

await registerConsumers({ bus, db, logger, events, dispatch });
await bus.start();
relay.start();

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
  dispatch,
  tracking,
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

// Offers due deliveries, expires unanswered offers and flags deliveries nobody took in time.
// One instance at a time does the pass (a Redis lock); the others skip.
const dispatcher = setInterval(() => {
  dispatch.tick().then(
    (done) => {
      if (done.offered || done.unassignable) logger.info(done, 'Dispatch pass');
    },
    (err: unknown) => logger.warn({ err }, 'Dispatch pass failed'),
  );
}, config.DISPATCH_TICK_SECONDS * 1000);
dispatcher.unref();

// Courier trail samples are written in batches; trails older than 30 days are deleted.
const trailWriter = setInterval(() => void tracking.flush(), 15_000);
trailWriter.unref();
const trailCleaner = setInterval(() => {
  tracking.clean().catch((err: unknown) => logger.warn({ err }, 'Trail cleanup failed'));
}, 60 * 60_000);
trailCleaner.unref();

startServer(app, {
  port: config.PORT,
  logger,
  onShutdown: [
    () => clearInterval(sweeper),
    () => clearInterval(dispatcher),
    () => clearInterval(trailWriter),
    () => clearInterval(trailCleaner),
    () => tracking.flush(),
    () => live.close(),
    () => relay.stop(),
    () => bus.close(),
    () => redis.quit(),
    () => db.$disconnect(),
  ],
});
