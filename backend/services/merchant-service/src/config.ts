import { baseEnvSchema, loadConfig, loadDotEnv } from '@dishpatch/common';
import { z } from 'zod';

export { SERVICE } from './service.js';

loadDotEnv();

export const config = loadConfig(
  baseEnvSchema.extend({
    PORT: z.coerce.number().int().positive().default(4002),
    DATABASE_URL: z.url(),
    REDIS_URL: z.url(),
    RABBITMQ_URL: z.url(),
    /** Frontend URL, for links in emails. */
    APP_URL: z.url().default('http://localhost:3000'),
    /** Without it, emails are only logged. */
    BREVO_API_KEY: z.string().optional(),
    EMAIL_FROM: z.email().default('no-reply@dishpatch.app'),
    /** Nominatim's usage policy asks for a User-Agent naming the application (add a contact URL). */
    GEOCODER_USER_AGENT: z.string().min(1).default('Dishpatch/0.1'),
    NOMINATIM_URL: z.url().default('https://nominatim.openstreetmap.org'),
  }),
);

export type Config = typeof config;
