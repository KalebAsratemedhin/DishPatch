import { baseEnvSchema, loadConfig, loadDotEnv } from '@dishpatch/common';
import { z } from 'zod';

export { SERVICE } from './service.js';

loadDotEnv();

export const config = loadConfig(
  baseEnvSchema.extend({
    PORT: z.coerce.number().int().positive().default(4001),
    DATABASE_URL: z.url(),
    REDIS_URL: z.url(),
    RABBITMQ_URL: z.url(),
    /** Signs access tokens; the gateway verifies them with the same secret. */
    JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
    ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().positive().default(15),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
    /** Frontend URL, for links in emails. */
    APP_URL: z.url().default('http://localhost:3000'),
    /** Without it, emails are only logged. */
    BREVO_API_KEY: z.string().optional(),
    EMAIL_FROM: z.email().default('no-reply@dishpatch.app'),
    /** Secure cookies need HTTPS; off for http://localhost. */
    COOKIE_SECURE: z
      .enum(['true', 'false'])
      .optional()
      .transform((value) => (value === undefined ? undefined : value === 'true')),
  }),
);

export type Config = typeof config;
