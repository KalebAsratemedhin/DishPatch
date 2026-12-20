import { createRedis } from '@dishpatch/cache';
import { createLogger, startServer } from '@dishpatch/common';
import { buildApp } from './app.js';
import { loadGatewayConfig, SERVICE, serviceTargets } from './config.js';
import { rateLimitByIp } from './rate-limit.js';
import { wakeServices } from './wake.js';

const config = loadGatewayConfig();
const logger = createLogger({
  service: SERVICE,
  level: config.LOG_LEVEL,
  pretty: config.NODE_ENV === 'development',
});

const redis = createRedis(config.REDIS_URL, SERVICE);
redis.on('error', (err) => logger.warn({ err: err.message }, 'Redis error'));

const targets = serviceTargets(config);

const app = buildApp({
  logger,
  internalToken: config.INTERNAL_API_TOKEN,
  corsOrigins: config.CORS_ORIGINS,
  targets,
  middleware: [
    wakeServices({
      targets: Object.values(targets),
      idleMs: config.WAKE_AFTER_IDLE_MINUTES * 60_000,
      logger,
    }),
    rateLimitByIp({ redis, limitPerMinute: config.RATE_LIMIT_PER_MINUTE, logger }),
  ],
  readinessChecks: { redis: () => redis.ping() },
});

startServer(app, { port: config.PORT, logger, onShutdown: [() => redis.quit()] });
