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
