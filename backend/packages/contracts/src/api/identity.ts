import { z } from 'zod';
import { API_KEY_SCOPES, type ApiKeyScope, type PlatformRole } from '../auth.js';

export const emailSchema = z
  .email('Enter a valid email address')
  .max(254)
  .transform((value) => value.trim().toLowerCase());

export const passwordSchema = z
  .string()
  .min(10, 'Use at least 10 characters')
  .max(128, 'Use at most 128 characters');

export const registerBody = z.object({
  name: z.string().trim().min(1, 'Enter your name').max(100),
  email: emailSchema,
  password: passwordSchema,
});
export type RegisterBody = z.input<typeof registerBody>;

export const loginBody = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password').max(128),
});
export type LoginBody = z.input<typeof loginBody>;

export const forgotPasswordBody = z.object({ email: emailSchema });
export const resetPasswordBody = z.object({ token: z.string().min(1), password: passwordSchema });
export const verifyEmailBody = z.object({ token: z.string().min(1) });

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
  platformRole: PlatformRole | null;
}

export interface AuthResponse {
  accessToken: string;
  user: UserProfile;
}

/** Storefront customer accounts (separate from staff users). */
export const customerRegisterBody = z.object({
  name: z.string().trim().min(1, 'Enter your name').max(100),
  email: emailSchema,
  password: passwordSchema,
  phone: z
    .string()
    .trim()
    .max(40)
    .nullish()
    .transform((value) => value || null),
});
export type CustomerRegisterBody = z.input<typeof customerRegisterBody>;

export const updateCustomerBody = customerRegisterBody.pick({ name: true, phone: true });
export type UpdateCustomerBody = z.input<typeof updateCustomerBody>;

export interface CustomerProfile {
  id: string;
  email: string;
  name: string;
  phone: string | null;
}

export interface CustomerAuthResponse {
  accessToken: string;
  customer: CustomerProfile;
}

export const createApiKeyBody = z.object({
  name: z.string().trim().min(1, 'Name the key').max(80),
  scopes: z.array(z.enum(API_KEY_SCOPES)).min(1, 'Pick at least one scope'),
});
export type CreateApiKeyBody = z.input<typeof createApiKeyBody>;

export interface ApiKeySummary {
  id: string;
  name: string;
  prefix: string;
  scopes: ApiKeyScope[];
  createdAt: string;
  lastUsedAt: string | null;
}

/** Returned once, at creation: the full key is never shown again. */
export interface CreatedApiKey extends ApiKeySummary {
  key: string;
}

/** Gateway → identity: resolves an API key. */
export interface ApiKeyVerification {
  apiKeyId: string;
  organizationId: string;
  scopes: ApiKeyScope[];
}
