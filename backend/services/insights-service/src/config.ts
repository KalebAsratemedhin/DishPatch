import { baseEnvSchema, loadConfig, loadDotEnv } from '@dishpatch/common';
import { z } from 'zod';

export const SERVICE = 'insights-service';

loadDotEnv();

export const config = loadConfig(
  baseEnvSchema.extend({
    PORT: z.coerce.number().int().positive().default(4005),
    DATABASE_URL: z.url(),
    REDIS_URL: z.url(),
    RABBITMQ_URL: z.url(),
  }),
);

export type Config = typeof config;
