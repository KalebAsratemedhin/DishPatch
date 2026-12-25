import type { NextRequest } from 'next/server';

/**
 * Same-origin proxy to the API gateway, limited to what customers need: discovery, branch menus,
 * placing orders, and their own account and orders. Anything else is a 404 here, so the storefront
 * can never be used to reach merchant or admin endpoints. Keeping the API on this origin makes the
 * customer refresh cookie first-party. API_URL is read at runtime, so one build works anywhere.
 */
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const ALLOWED: { method: string; path: RegExp; cookies?: true }[] = [
  { method: 'GET', path: /^\/merchant\/public\/restaurants$/ },
  { method: 'GET', path: new RegExp(`^/merchant/public/branches/${UUID}/menu$`, 'i') },
  // Address search and pin-to-address on the delivery map.
  { method: 'GET', path: /^\/merchant\/public\/geocoding\/(search|reverse)$/ },
  { method: 'POST', path: new RegExp(`^/order/public/branches/${UUID}/orders$`, 'i') },
  // Paying online: whether it's possible, and what became of a payment.
  { method: 'GET', path: new RegExp(`^/order/public/branches/${UUID}/payment-options$`, 'i') },
  { method: 'POST', path: new RegExp(`^/order/public/branches/${UUID}/delivery-quote$`, 'i') },
  { method: 'GET', path: /^\/order\/public\/payments\/[\w-]+$/ },
  {
    method: 'POST',
    path: /^\/identity\/customer\/auth\/(register|login|refresh|logout)$/,
    cookies: true,
  },
  { method: 'GET', path: /^\/identity\/customer\/me$/ },
  { method: 'PATCH', path: /^\/identity\/customer\/me$/ },
  { method: 'PUT', path: /^\/identity\/customer\/me\/(email|password)$/ },
  { method: 'POST', path: /^\/identity\/customer\/me\/sessions\/end-others$/ },
  // Closing the account also clears the refresh cookie.
  { method: 'POST', path: /^\/identity\/customer\/me\/delete$/, cookies: true },
  { method: 'GET', path: /^\/identity\/customer\/me\/addresses$/ },
  { method: 'POST', path: /^\/identity\/customer\/me\/addresses$/ },
  { method: 'PUT', path: new RegExp(`^/identity/customer/me/addresses/${UUID}$`, 'i') },
  { method: 'DELETE', path: new RegExp(`^/identity/customer/me/addresses/${UUID}$`, 'i') },
  { method: 'GET', path: new RegExp(`^/order/customer/orders(/${UUID})?$`, 'i') },
  { method: 'PUT', path: new RegExp(`^/order/customer/orders/${UUID}/review$`, 'i') },
  { method: 'GET', path: /^\/order\/public\/ratings$/ },
  { method: 'GET', path: new RegExp(`^/order/public/restaurants/${UUID}/reviews$`, 'i') },
];

/** Request headers passed on to the gateway; cookies only to the customer auth routes. */
const FORWARDED = ['accept', 'authorization', 'content-type', 'idempotency-key', 'user-agent'];

/** Free Render services can take up to a minute to wake. */
const TIMEOUT_MS = 100_000;

function clientIp(req: NextRequest): string | undefined {
  return (
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    undefined
  );
}

const notFound = () =>
  Response.json({ error: { code: 'NOT_FOUND', message: 'Not found' } }, { status: 404 });

async function proxy(req: NextRequest, { params }: { params: Promise<{ path?: string[] }> }) {
  const { path = [] } = await params;
  const route = path.map((p) => `/${encodeURIComponent(p)}`).join('');
  const rule = ALLOWED.find((r) => r.method === req.method && r.path.test(route));
  if (!rule) return notFound();

  const base = (process.env.API_URL ?? 'http://localhost:4000').replace(/\/$/, '');
  const headers = new Headers();
  for (const name of FORWARDED) {
    const value = req.headers.get(name);
    if (value) headers.set(name, value);
  }
  const cookie = req.headers.get('cookie');
  if (rule.cookies && cookie) headers.set('cookie', cookie);
  // Lets the gateway rate-limit per customer instead of per storefront server.
  const secret = process.env.API_PROXY_SECRET;
  const ip = clientIp(req);
  if (secret && ip) {
    headers.set('x-dishpatch-proxy', secret);
    headers.set('x-dishpatch-client-ip', ip);
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${base}/api${route}${req.nextUrl.search}`, {
      method: req.method,
      headers,
      body: req.method === 'GET' || req.method === 'DELETE' ? undefined : await req.arrayBuffer(),
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return Response.json(
      { error: { code: 'GATEWAY_UNREACHABLE', message: 'Ordering is unavailable right now' } },
      { status: 502 },
    );
  }

  const out = new Headers();
  for (const name of ['content-type', 'cache-control', 'idempotent-replayed', 'retry-after']) {
    const value = upstream.headers.get(name);
    if (value) out.set(name, value);
  }
  if (rule.cookies) {
    for (const value of upstream.headers.getSetCookie()) out.append('set-cookie', value);
  }
  return new Response(upstream.body, { status: upstream.status, headers: out });
}

export { proxy as DELETE, proxy as GET, proxy as PATCH, proxy as POST, proxy as PUT };
