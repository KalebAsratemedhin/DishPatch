import { createRedis } from '@dishpatch/cache';
import { createLogger, createMailer, startServer } from '@dishpatch/common';
import { MessageBus, OutboxRelay } from '@dishpatch/messaging';
import { buildApp } from './app.js';
import { config, SERVICE } from './config.js';
import { registerConsumers } from './consumers/index.js';
import { createDb } from './infra/db.js';
import { createEventPublisher } from './infra/events.js';
import { createMerchantClient } from './infra/merchant.js';
import { createAnalytics } from './modules/analytics/index.js';
import { createNotifications } from './modules/notifications/index.js';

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
const merchant = createMerchantClient({
  baseUrl: config.MERCHANT_SERVICE_URL,
  token: config.INTERNAL_API_TOKEN,
  redis,
});
const notifications = createNotifications({
  db,
  events,
  logger,
  merchant,
  mailer: createMailer({
    brevoApiKey: config.BREVO_API_KEY,
    from: { email: config.EMAIL_FROM, name: 'Dishpatch' },
    logger,
    logUnsent: config.NODE_ENV !== 'production',
  }),
  appUrl: config.APP_URL,
  webhookSecret: config.BREVO_WEBHOOK_SECRET,
});

const analytics = createAnalytics({ db, merchant, redis, logger });

await registerConsumers({
  bus,
  db,
  logger,
  notifications,
  analytics,
  logPayloads: config.NODE_ENV !== 'production',
});
await bus.start();
relay.start();

const app = buildApp(
  {
    logger,
    internalToken: config.INTERNAL_API_TOKEN,
    events,
    devRoutes: config.NODE_ENV !== 'production',
    readinessChecks: {
      database: () => db.$queryRaw`SELECT 1`,
      redis: () => redis.ping(),
      rabbitmq: () => bus.check(),
    },
  },
  notifications,
  analytics,
);

// Emails go out as their events arrive; this picks up retries (and whatever a restart left).
const sender = setInterval(() => notifications.kick(), 10_000);
// Reports follow events within seconds; this picks up what a restart left.
const refresher = setInterval(() => analytics.kick(), 60_000);
analytics.kick();
const cleaner = setInterval(() => {
  notifications
    .clean()
    .catch((err: unknown) => logger.warn({ err }, 'Notification cleanup failed'));
}, 60 * 60_000);

startServer(app, {
  port: config.PORT,
  logger,
  onShutdown: [
    () => clearInterval(sender),
    () => clearInterval(cleaner),
    () => clearInterval(refresher),
    () => relay.stop(),
    () => bus.close(),
    () => redis.quit(),
    () => db.$disconnect(),
  ],
});
