import { cacheKey, createRedis } from '@dishpatch/cache';
import { createLogger, startServer } from '@dishpatch/common';
import { buildApp } from './app.js';
import { CREDENTIAL_ROUTES, PUBLIC_GEOCODING_ROUTES } from './auth/routes.js';
import { createEntitlementsLookup, createGatewayAuth } from './auth/lookups.js';
import { loadGatewayConfig, SERVICE, serviceTargets } from './config.js';
import { clientIpResolver, rateLimiter } from './rate-limit.js';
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
const clientIp = clientIpResolver(config.API_PROXY_SECRET);

const entitlementsOf = createEntitlementsLookup({
  redis,
  logger,
  internalToken: config.INTERNAL_API_TOKEN,
  merchantUrl: targets.merchant,
});

const app = buildApp({
  logger,
  internalToken: config.INTERNAL_API_TOKEN,
  corsOrigins: config.CORS_ORIGINS,
  targets,
  auth: createGatewayAuth({
    redis,
    logger,
    jwtSecret: config.JWT_SECRET,
    internalToken: config.INTERNAL_API_TOKEN,
    identityUrl: targets.identity,
    merchantUrl: targets.merchant,
  }),
  middleware: [
    wakeServices({
      targets: Object.values(targets),
      idleMs: config.WAKE_AFTER_IDLE_MINUTES * 60_000,
      logger,
    }),
    rateLimiter({
      redis,
      limitPerMinute: config.RATE_LIMIT_PER_MINUTE,
      key: (req) => cacheKey('gateway', 'rate', 'ip', clientIp(req)),
      logger,
    }),
    rateLimiter({
      redis,
      limitPerMinute: config.RATE_LIMIT_CREDENTIALS_PER_MINUTE,
      key: (req) =>
        CREDENTIAL_ROUTES.test(req.path)
          ? cacheKey('gateway', 'rate', 'auth', clientIp(req))
          : null,
      logger,
    }),
    rateLimiter({
      redis,
      limitPerMinute: config.RATE_LIMIT_GEOCODING_PER_MINUTE,
      key: (req) =>
        PUBLIC_GEOCODING_ROUTES.test(req.path)
          ? cacheKey('gateway', 'rate', 'geocode', clientIp(req))
          : null,
      logger,
    }),
  ],
  afterAuth: [
    rateLimiter({
      redis,
      // By plan; the configured limit when the plan can't be looked up.
      limitPerMinute: async (res) => {
        const actor = res.locals.actor;
        const plan = actor?.kind === 'api_key' ? await entitlementsOf(actor.organization.id) : null;
        return plan?.apiRequestsPerMinute ?? config.RATE_LIMIT_PER_API_KEY_PER_MINUTE;
      },
      key: (_req, res) =>
        res.locals.actor?.kind === 'api_key'
          ? cacheKey('gateway', 'rate', 'key', res.locals.actor.apiKeyId)
          : null,
      logger,
    }),
  ],
  readinessChecks: { redis: () => redis.ping() },
});

startServer(app, { port: config.PORT, logger, onShutdown: [() => redis.quit()] });
