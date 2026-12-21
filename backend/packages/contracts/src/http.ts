/** Headers shared by the gateway and services. */
export const HEADERS = {
  correlationId: 'x-correlation-id',
  /** Shared secret proving a request comes from the gateway or another service. */
  internalToken: 'x-internal-token',
  /** The caller (see `Actor`), set by the gateway: base64url JSON. */
  actor: 'x-dishpatch-actor',
  /** HMAC-SHA256 of the actor header, keyed with the internal token. */
  actorSignature: 'x-dishpatch-actor-signature',
  /** The organization the client is acting in. */
  organizationId: 'x-organization-id',
  /** Partner API key (instead of a bearer token). */
  apiKey: 'x-api-key',
} as const;

/** Name and path of the httpOnly refresh-token cookie. */
export const REFRESH_COOKIE = { name: 'dp_refresh', path: '/api/identity/auth' } as const;
/** Customers' refresh cookie (storefront), scoped to the customer auth routes. */
export const CUSTOMER_REFRESH_COOKIE = {
  name: 'dp_customer_refresh',
  path: '/api/identity/customer/auth',
} as const;

/** Error body every service returns. */
export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}
