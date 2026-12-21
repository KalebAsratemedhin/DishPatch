import type { NextRequest } from 'next/server';

/**
 * Same-origin proxy to the API gateway: the browser calls /api/* here, and this forwards to
 * `${API_URL}/api/*`. Keeping the API on the app's own origin makes the httpOnly refresh cookie
 * first-party (browsers such as Safari and Brave block third-party cookies between, say, a Vercel
 * frontend and a Render gateway). API_URL is read at runtime, so one build works anywhere.
 */

const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'transfer-encoding',
  'te',
  'trailer',
  'upgrade',
  'proxy-authorization',
  'proxy-authenticate',
  'host',
  'content-length',
  // fetch() decompresses the upstream body.
  'content-encoding',
]);

/** Free Render services can take up to a minute to wake. */
const TIMEOUT_MS = 100_000;

function clientIp(req: NextRequest): string | undefined {
  return (
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    undefined
  );
}

async function proxy(req: NextRequest, { params }: { params: Promise<{ path?: string[] }> }) {
  const { path = [] } = await params;
  const base = (process.env.API_URL ?? 'http://localhost:4000').replace(/\/$/, '');
  const target = new URL(`${base}/api${path.map((p) => `/${encodeURIComponent(p)}`).join('')}`);
  target.search = req.nextUrl.search;

  const headers = new Headers();
  req.headers.forEach((value, key) => {
    if (!HOP_BY_HOP.has(key) && !key.startsWith('x-dishpatch-')) headers.set(key, value);
  });
  // Lets the gateway rate-limit per visitor instead of per frontend server.
  const secret = process.env.API_PROXY_SECRET;
  const ip = clientIp(req);
  if (secret && ip) {
    headers.set('x-dishpatch-proxy', secret);
    headers.set('x-dishpatch-client-ip', ip);
  }

  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  // Event streams (the live order board) stay open until the browser leaves: no timeout.
  const streaming = req.headers.get('accept')?.includes('text/event-stream');
  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method: req.method,
      headers,
      body: hasBody ? await req.arrayBuffer() : undefined,
      redirect: 'manual',
      signal: streaming ? req.signal : AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return Response.json(
      { error: { code: 'GATEWAY_UNREACHABLE', message: 'The Dishpatch API is unreachable' } },
      { status: 502 },
    );
  }

  const out = new Headers();
  upstream.headers.forEach((value, key) => {
    if (!HOP_BY_HOP.has(key) && key !== 'set-cookie') out.set(key, value);
  });
  for (const cookie of upstream.headers.getSetCookie()) out.append('set-cookie', cookie);
  return new Response(upstream.body, { status: upstream.status, headers: out });
}

export { proxy as DELETE, proxy as GET, proxy as PATCH, proxy as POST, proxy as PUT };
