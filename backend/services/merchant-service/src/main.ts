import { cacheKey, createRedis, rateLimit, sharedKeys } from '@dishpatch/cache';
import { createLogger, createMailer, startServer } from '@dishpatch/common';
import { MessageBus, OutboxRelay } from '@dishpatch/messaging';
import { buildApp } from './app.js';
import { config, SERVICE } from './config.js';
import { registerConsumers } from './consumers/index.js';
import { createDb } from './infra/db.js';
import { createEventPublisher } from './infra/events.js';
import { createNominatimGeocoder } from './infra/geocoder.js';
import { createCloudinaryImages, parseCloudinaryUrl } from './infra/images.js';
import { createRedisMenuCache } from './infra/menu-cache.js';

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
  db,
  events: createEventPublisher(db, relay),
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
