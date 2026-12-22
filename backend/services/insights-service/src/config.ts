import { baseEnvSchema, loadConfig, loadDotEnv } from '@dishpatch/common';
import { z } from 'zod';

export { SERVICE } from './service.js';

loadDotEnv();

export const config = loadConfig(
  baseEnvSchema.extend({
    PORT: z.coerce.number().int().positive().default(4005),
    DATABASE_URL: z.url(),
    REDIS_URL: z.url(),
    RABBITMQ_URL: z.url(),
    /** Restaurants' names, phones and time zones, for emails (merchant's internal lookup). */
    MERCHANT_SERVICE_URL: z.url().default('http://localhost:4002'),
    /** Only for importing history from before analytics (src/import-history.ts). */
    ORDER_SERVICE_URL: z.url().default('http://localhost:4003'),
    LOGISTICS_SERVICE_URL: z.url().default('http://localhost:4004'),
    /** Frontend URL, for tracking links in emails. */
    APP_URL: z.url().default('http://localhost:3000'),
    /** Without it, emails are only logged. */
    BREVO_API_KEY: z.string().optional(),
    EMAIL_FROM: z.email().default('no-reply@dishpatch.app'),
    /** The last part of the webhook address given to Brevo. Without it the webhook is off. */
    BREVO_WEBHOOK_SECRET: z
      .string()
      .optional()
      .transform((value) => value || undefined)
      .pipe(z.string().min(16).optional()),
  }),
);

export type Config = typeof config;
