import { baseEnvSchema, loadConfig, loadDotEnv } from '@dishpatch/common';
import { z } from 'zod';

export { SERVICE } from './service.js';

loadDotEnv();

export const config = loadConfig(
  baseEnvSchema.extend({
    PORT: z.coerce.number().int().positive().default(4004),
    DATABASE_URL: z.url(),
    REDIS_URL: z.url(),
    RABBITMQ_URL: z.url(),
    /** Where restaurants are (merchant's internal branch lookup), to send couriers there. */
    MERCHANT_SERVICE_URL: z.url().default('http://localhost:4002'),
    /**
     * OSRM for road travel times (default: the public demo server, at most 1 request a second).
     * Set to "off" to estimate from straight-line distance only.
     */
    OSRM_URL: z.string().default('https://router.project-osrm.org'),
    /** How often dispatch looks for due deliveries and expired offers. */
    DISPATCH_TICK_SECONDS: z.coerce.number().int().min(1).max(60).default(5),
    /**
     * cloudinary://<api_key>:<api_secret>@<cloud_name>, for courier documents (stored privately).
     * Without it, couriers can't upload documents and ops verify them in person.
     */
    CLOUDINARY_URL: z
      .string()
      .optional()
      .transform((value) => value || undefined)
      .pipe(z.string().startsWith('cloudinary://').optional()),
  }),
);

export type Config = typeof config;
