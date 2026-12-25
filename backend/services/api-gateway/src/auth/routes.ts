import type { ApiKeyScope } from '@dishpatch/contracts';

interface RouteRule {
  method: string;
  /** Matched against the path after /api, e.g. /identity/auth/login. */
  path: RegExp;
}

/** Routes that work without signing in. Everything else needs a token or an API key. */
const PUBLIC_ROUTES: RouteRule[] = [
  { method: 'GET', path: /^\/?$/ },
  {
    method: 'POST',
    path: /^\/identity\/auth\/(register|login|refresh|logout|password\/forgot|password\/reset|email\/verify)$/,
  },
  { method: 'GET', path: /^\/merchant\/invitations\/lookup\/[^/]+$/ },
  // Storefront customer accounts.
  { method: 'POST', path: /^\/identity\/customer\/auth\/(register|login|refresh|logout)$/ },
  // Listed restaurants (discover/search), and branch menus as customer channels see them.
  { method: 'GET', path: /^\/merchant\/public\/restaurants$/ },
  // Branch menus, as customer channels see them.
  { method: 'GET', path: /^\/merchant\/public\/branches\/[^/]+\/menu$/ },
  // The ordering API for restaurants' own websites and apps.
  { method: 'POST', path: /^\/order\/public\/branches\/[^/]+\/orders$/ },
  // Paying for an order online: the unguessable token is the permission.
  { method: 'GET', path: /^\/order\/public\/branches\/[^/]+\/payment-options$/ },
  { method: 'POST', path: /^\/order\/public\/branches\/[^/]+\/delivery-quote$/ },
  { method: 'GET', path: /^\/order\/public\/payments\/[^/]+$/ },
  // Address search and pin-to-address for delivery addresses (limited per IP).
  { method: 'GET', path: /^\/merchant\/public\/geocoding\/(search|reverse)$/ },
  // Restaurant ratings and reviews.
  { method: 'GET', path: /^\/order\/public\/ratings$/ },
  { method: 'GET', path: /^\/order\/public\/restaurants\/[^/]+\/reviews$/ },
  // The review link in a customer's email: the unguessable token is the permission.
  { method: 'GET', path: /^\/order\/public\/reviews\/[^/]+$/ },
  { method: 'PUT', path: /^\/order\/public\/reviews\/[^/]+$/ },
  // A customer's tracking link: the unguessable token is the permission.
  { method: 'GET', path: /^\/logistics\/public\/tracking\/[^/]+(\/stream)?$/ },
  // Brevo reports what happened to emails (the last part is a shared secret).
  { method: 'POST', path: /^\/insights\/public\/webhooks\/brevo\/[^/]+$/ },
  // Stripe reports payments (merchant checks its signature).
  { method: 'POST', path: /^\/merchant\/public\/webhooks\/stripe$/ },
  // And customers' order payments (order-service checks the signature).
  { method: 'POST', path: /^\/order\/public\/webhooks\/stripe$/ },
];

/** Public address lookups: each one is a request to the shared OpenStreetMap geocoder. */
export const PUBLIC_GEOCODING_ROUTES = /^\/merchant\/public\/geocoding\//;

/** Credential endpoints: rate-limited harder per IP (password guessing, email flooding). */
export const CREDENTIAL_ROUTES =
  /^\/identity\/(auth\/(register|login|password\/forgot|password\/reset)|customer\/auth\/(register|login)|customer\/me\/(email|password|delete))$/;

/**
 * What a signed-in customer may call, besides public routes (where their token, when sent, links
 * e.g. an order to their account). Customer tokens open nothing else.
 */
const CUSTOMER_ROUTES: RouteRule[] = [
  { method: 'GET', path: /^\/identity\/customer\/me$/ },
  { method: 'PATCH', path: /^\/identity\/customer\/me$/ },
  { method: 'PUT', path: /^\/identity\/customer\/me\/(email|password)$/ },
  { method: 'POST', path: /^\/identity\/customer\/me\/(delete|sessions\/end-others)$/ },
  { method: 'GET', path: /^\/identity\/customer\/me\/addresses$/ },
  { method: 'POST', path: /^\/identity\/customer\/me\/addresses$/ },
  { method: 'PUT', path: /^\/identity\/customer\/me\/addresses\/[^/]+$/ },
  { method: 'DELETE', path: /^\/identity\/customer\/me\/addresses\/[^/]+$/ },
  { method: 'GET', path: /^\/order\/customer\/orders(\/[^/]+)?$/ },
  { method: 'PUT', path: /^\/order\/customer\/orders\/[^/]+\/review$/ },
];

/** What each API key scope opens. API keys can call nothing else. */
const API_KEY_ROUTES: Record<ApiKeyScope, RouteRule[]> = {
  'branches:read': [{ method: 'GET', path: /^\/merchant\/branches(\/[^/]+)?$/ }],
  'orders:read': [{ method: 'GET', path: /^\/order\/orders(\/.*)?$/ }],
  'orders:write': [
    { method: 'POST', path: /^\/order\/orders(\/.*)?$/ },
    { method: 'PATCH', path: /^\/order\/orders\/.+$/ },
    // Partner webhooks in the partner's own format.
    { method: 'POST', path: /^\/order\/partners\/[^/]+\/orders$/ },
  ],
};

const matches = (rules: RouteRule[], method: string, path: string) =>
  rules.some((rule) => rule.method === method && rule.path.test(path));

export const isPublicRoute = (method: string, path: string) => matches(PUBLIC_ROUTES, method, path);

export const customerMayCall = (method: string, path: string) =>
  matches(CUSTOMER_ROUTES, method, path) || isPublicRoute(method, path);

export const apiKeyMayCall = (scopes: ApiKeyScope[], method: string, path: string) =>
  scopes.some((scope) => matches(API_KEY_ROUTES[scope], method, path));

/** /api/<service>/internal/* is for service-to-service calls only. */
export const isInternalRoute = (path: string) => /^\/[^/]+\/internal(\/|$)/.test(path);

/** /api/<service>/admin/* is for Dishpatch staff (platform admins) only. */
export const isAdminRoute = (path: string) => /^\/[^/]+\/admin(\/|$)/.test(path);
