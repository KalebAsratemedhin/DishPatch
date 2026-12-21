import { baseEnvSchema, loadConfig, loadDotEnv } from '@dishpatch/common';
import { z } from 'zod';

export { SERVICE } from './service.js';

loadDotEnv();

export const config = loadConfig(
  baseEnvSchema.extend({
    PORT: z.coerce.number().int().positive().default(4003),
    DATABASE_URL: z.url(),
    REDIS_URL: z.url(),
    RABBITMQ_URL: z.url(),
    /** merchant-service, for branches, menu prices and geocoding (its /internal endpoints). */
    MERCHANT_SERVICE_URL: z.url().default('http://localhost:4002'),
    /** How often unaccepted orders past their deadline are rejected. */
    ORDER_TIMEOUT_SWEEP_SECONDS: z.coerce.number().int().positive().default(15),
  }),
);

export type Config = typeof config;
