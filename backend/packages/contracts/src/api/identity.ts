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

/** Account security: each needs the current password. */
export const changeCustomerEmailBody = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password').max(128),
});
export type ChangeCustomerEmailBody = z.input<typeof changeCustomerEmailBody>;

export const changeCustomerPasswordBody = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password').max(128),
    newPassword: passwordSchema,
  })
  .refine((body) => body.currentPassword !== body.newPassword, {
    message: 'Choose a password you haven’t used here',
    path: ['newPassword'],
  });
export type ChangeCustomerPasswordBody = z.input<typeof changeCustomerPasswordBody>;

export const deleteCustomerBody = z.object({
  password: z.string().min(1, 'Enter your password').max(128),
});
export type DeleteCustomerBody = z.input<typeof deleteCustomerBody>;

/** A customer's saved delivery address. */
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => value || null);

export const customerAddressBody = z.object({
  label: z.string().trim().min(1, 'Name this address, e.g. Home').max(40),
  line1: z.string().trim().min(1, 'Enter the street address').max(200),
  line2: optional(200),
  city: z.string().trim().min(1, 'Enter the city').max(100),
  postalCode: optional(20),
  country: z.string().trim().min(2, 'Enter the country').max(100),
  /** For the courier: floor, door code, landmarks. */
  instructions: optional(300),
  location: z
    .object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) })
    .nullish()
    .transform((value) => value ?? null),
  /** Make this the address checkout picks first. */
  isDefault: z.boolean().optional(),
});
export type CustomerAddressBody = z.input<typeof customerAddressBody>;

export interface CustomerAddress {
  id: string;
  label: string;
  line1: string;
  line2: string | null;
  city: string;
  postalCode: string | null;
  country: string;
  instructions: string | null;
  location: { lat: number; lng: number } | null;
  isDefault: boolean;
}

/** At most this many saved addresses per customer. */
export const MAX_CUSTOMER_ADDRESSES = 10;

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
