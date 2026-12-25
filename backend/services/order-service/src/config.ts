import { baseEnvSchema, loadConfig, loadDotEnv } from '@dishpatch/common';
import { z } from 'zod';

/** Blank counts as not set. */
const optionalSecret = z
  .string()
  .optional()
  .transform((value) => value?.trim() || undefined);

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
    /** The storefront's URL: customers come back to it after paying. */
    STOREFRONT_URL: z.url().default('http://localhost:3001'),
    /** Stripe's secret key (sk_test_… outside production). Without it, nobody pays online. */
    STRIPE_SECRET_KEY: optionalSecret,
    /** Signs Stripe's webhook calls (whsec_…); optional, payments are also checked by polling. */
    STRIPE_WEBHOOK_SECRET: optionalSecret,
    /** How often unaccepted orders past their deadline are rejected. */
    ORDER_TIMEOUT_SWEEP_SECONDS: z.coerce.number().int().positive().default(15),
  }),
);

export type Config = typeof config;
