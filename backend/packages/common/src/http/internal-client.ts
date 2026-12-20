import { HEADERS } from '@dishpatch/contracts';
import { getCorrelationId } from '../context.js';
import { AppError } from '../errors.js';

export interface InternalClientOptions {
  /** Base URL of the target service, e.g. https://dishpatch-merchant.onrender.com */
  baseUrl: string;
  token: string;
  timeoutMs?: number;
}

export interface InternalRequest {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

/** Service-to-service HTTP client: adds the internal token and correlation id, enforces a timeout. */
export function createInternalClient({
  baseUrl,
  token,
  timeoutMs = 10_000,
}: InternalClientOptions) {
  const base = baseUrl.replace(/\/$/, '');

  return async function request<T>(path: string, init: InternalRequest = {}): Promise<T> {
    const headers: Record<string, string> = {
      [HEADERS.internalToken]: token,
      ...init.headers,
    };
    const correlationId = getCorrelationId();
    if (correlationId) headers[HEADERS.correlationId] = correlationId;
    if (init.body !== undefined) headers['content-type'] = 'application/json';

    const response = await fetch(`${base}${path}`, {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(timeoutMs),
    });

    const text = await response.text();
    const data: unknown = text ? JSON.parse(text) : undefined;
    if (!response.ok) {
      const error = (data as { error?: { code?: string; message?: string } } | undefined)?.error;
      throw new AppError(
        response.status >= 500 ? 502 : response.status,
        error?.code ?? 'UPSTREAM_ERROR',
        error?.message ?? `Upstream ${path} responded ${response.status}`,
      );
    }
    return data as T;
  };
}
