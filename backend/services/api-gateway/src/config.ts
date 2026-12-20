import { baseEnvSchema, loadConfig, loadDotEnv } from '@dishpatch/common';
import { BACKEND_SERVICES, type BackendService } from '@dishpatch/contracts';
import { z } from 'zod';

export const SERVICE = 'api-gateway';

const serviceUrls = Object.fromEntries(
  BACKEND_SERVICES.map((name) => [`${name.toUpperCase()}_SERVICE_URL`, z.url()]),
) as Record<`${Uppercase<BackendService>}_SERVICE_URL`, z.ZodURL>;

export const configSchema = baseEnvSchema.extend({
  PORT: z.coerce.number().int().positive().default(4000),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:3000')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),
  REDIS_URL: z.url(),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(300),
  /** After this long without traffic, the next request wakes every backend service. */
  WAKE_AFTER_IDLE_MINUTES: z.coerce.number().positive().default(10),
  ...serviceUrls,
});

export type Config = z.infer<typeof configSchema>;

export function loadGatewayConfig(): Config {
  loadDotEnv();
  return loadConfig(configSchema);
}

export function serviceTargets(config: Config): Record<BackendService, string> {
  return Object.fromEntries(
    BACKEND_SERVICES.map((name) => [
      name,
      config[`${name.toUpperCase() as Uppercase<BackendService>}_SERVICE_URL`],
    ]),
  ) as Record<BackendService, string>;
}
