import { createRedis } from '@dishpatch/cache';
import { createInternalClient, createLogger } from '@dishpatch/common';
import { config, SERVICE } from './config.js';
import { createDb } from './infra/db.js';
import { createMerchantClient } from './infra/merchant.js';
import { importHistory } from './modules/analytics/index.js';

/**
 * Run once, after deploying analytics (`pnpm analytics:import`): fills reports with orders,
 * deliveries, shifts and fees from before. The other services must be running.
 */
const logger = createLogger({ service: SERVICE, level: config.LOG_LEVEL, pretty: true });
const db = createDb(config.DATABASE_URL);
const redis = createRedis(config.REDIS_URL, `${SERVICE}-import`);
redis.on('error', (err) => logger.warn({ err: err.message }, 'Redis error'));

const client = (baseUrl: string) =>
  createInternalClient({ baseUrl, token: config.INTERNAL_API_TOKEN, timeoutMs: 60_000 });

try {
  const imported = await importHistory({
    db,
    logger,
    merchant: createMerchantClient({
      baseUrl: config.MERCHANT_SERVICE_URL,
      token: config.INTERNAL_API_TOKEN,
      redis,
    }),
    services: {
      orders: client(config.ORDER_SERVICE_URL),
      merchant: client(config.MERCHANT_SERVICE_URL),
      logistics: client(config.LOGISTICS_SERVICE_URL),
    },
  });
  logger.info(imported, 'History imported');
} catch (err) {
  logger.error({ err }, 'Import failed. It is safe to run it again.');
  process.exitCode = 1;
} finally {
  redis.disconnect();
  await db.$disconnect();
}
