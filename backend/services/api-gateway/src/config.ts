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
  /** Verifies access tokens; the same secret identity-service signs them with. */
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  /** Shared with the frontend's /api proxy, which forwards each visitor's IP (for rate limits). */
  API_PROXY_SECRET: z.string().min(16).optional(),
  /** Per IP, all API traffic. */
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(300),
  /** Per IP, sign-in / sign-up / password reset (password guessing, email flooding). */
  RATE_LIMIT_CREDENTIALS_PER_MINUTE: z.coerce.number().int().positive().default(20),
  /** Per partner API key. */
  RATE_LIMIT_PER_API_KEY_PER_MINUTE: z.coerce.number().int().positive().default(600),
  /** Public address lookups per IP (each may reach the shared OpenStreetMap geocoder). */
  RATE_LIMIT_GEOCODING_PER_MINUTE: z.coerce.number().int().positive().default(20),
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
