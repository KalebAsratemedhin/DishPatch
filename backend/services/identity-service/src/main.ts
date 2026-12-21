import { createRedis, sharedKeys } from '@dishpatch/cache';
import { createLogger, createMailer, startServer } from '@dishpatch/common';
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

const accessTokenTtlSeconds = config.ACCESS_TOKEN_TTL_MINUTES * 60;

const app = buildApp({
  logger,
  internalToken: config.INTERNAL_API_TOKEN,
  db,
  events: createEventPublisher(db, relay),
  mailer: createMailer({
    brevoApiKey: config.BREVO_API_KEY,
    from: { email: config.EMAIL_FROM, name: 'Dishpatch' },
    logger,
    logUnsent: config.NODE_ENV !== 'production',
  }),
  // A revoked session's access tokens die with it: they live at most this long anyway.
  denylist: {
    revoke: async (sessionId) => {
      await redis.set(sharedKeys.revokedSession(sessionId), '1', 'EX', accessTokenTtlSeconds);
    },
  },
  apiKeyCache: {
    forget: async (keyHash) => {
      await redis.del(sharedKeys.apiKey(keyHash));
    },
  },
  settings: {
    jwtSecret: config.JWT_SECRET,
    accessTokenTtlSeconds,
    refreshTokenTtlDays: config.REFRESH_TOKEN_TTL_DAYS,
    cookieSecure: config.COOKIE_SECURE ?? config.NODE_ENV === 'production',
    appUrl: config.APP_URL,
  },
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
