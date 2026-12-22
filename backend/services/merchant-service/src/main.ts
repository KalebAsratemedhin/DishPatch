import { cacheKey, createRedis, rateLimit, sharedKeys } from '@dishpatch/cache';
import { createLogger, createMailer, startServer } from '@dishpatch/common';
import { MessageBus, OutboxRelay } from '@dishpatch/messaging';
import { buildApp, createServices, type AppDeps } from './app.js';
import { config, SERVICE } from './config.js';
import { registerConsumers } from './consumers/index.js';
import { createDb } from './infra/db.js';
import { createEventPublisher } from './infra/events.js';
import { createNominatimGeocoder } from './infra/geocoder.js';
import { createCloudinaryImages, parseCloudinaryUrl } from './infra/images.js';
import { createRedisMenuCache } from './infra/menu-cache.js';
import { createDisabledPayments, createStripePayments } from './infra/payments.js';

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

const deps: AppDeps = {
  logger,
  internalToken: config.INTERNAL_API_TOKEN,
  db,
  events,
  geocoder: createNominatimGeocoder({
    redis,
    baseUrl: config.NOMINATIM_URL,
    userAgent: config.GEOCODER_USER_AGENT,
    logger,
  }),
  // 30 address lookups a minute per user; if Redis is down, allow (the geocoder still throttles).
  lookupLimiter: {
    allow: (userId) =>
      rateLimit(redis, cacheKey('merchant', 'rate', 'geocode', userId), 30, 60)
        .then((result) => result.allowed)
        .catch(() => true),
  },
  mailer: createMailer({
    brevoApiKey: config.BREVO_API_KEY,
    from: { email: config.EMAIL_FROM, name: 'Dishpatch' },
    logger,
    logUnsent: config.NODE_ENV !== 'production',
  }),
  membershipCache: {
    forget: async (userId, organizationId) => {
      await redis.del(sharedKeys.membership(userId, organizationId));
    },
  },
  appUrl: config.APP_URL,
  menuCache: createRedisMenuCache(redis),
  images: createCloudinaryImages(parseCloudinaryUrl(config.CLOUDINARY_URL)),
  payments: config.STRIPE_SECRET_KEY
    ? createStripePayments({
        secretKey: config.STRIPE_SECRET_KEY,
        webhookSecret: config.STRIPE_WEBHOOK_SECRET,
      })
    : createDisabledPayments(),
  entitlementsCache: {
    // Never fails the change: the cached copy expires within minutes anyway.
    forget: async (organizationId) => {
      await redis
        .del(sharedKeys.entitlements(organizationId))
        .catch((err: unknown) => logger.warn({ err }, 'Could not clear cached entitlements'));
    },
  },
  devRoutes: config.NODE_ENV !== 'production',
  readinessChecks: {
    database: () => db.$queryRaw`SELECT 1`,
    redis: () => redis.ping(),
    rabbitmq: () => bus.check(),
  },
};
const services = createServices(deps);

await registerConsumers({ bus, db, logger, events, billing: services.billing });
await bus.start();
relay.start();

const app = buildApp(deps, services);

// Invoices months that ended and charges what is due; catches up after the service slept.
const biller = setInterval(() => services.billing.kick(), 60_000);
services.billing.kick();

startServer(app, {
  port: config.PORT,
  logger,
  onShutdown: [
    () => clearInterval(biller),
    () => relay.stop(),
    () => bus.close(),
    () => redis.quit(),
    () => db.$disconnect(),
  ],
});
