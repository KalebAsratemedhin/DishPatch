import type { ClientRequest } from 'node:http';
import { getCorrelationId, signActor, type Logger } from '@dishpatch/common';
import { HEADERS } from '@dishpatch/contracts';
import type { Request, Response } from 'express';
import { createProxyMiddleware } from 'http-proxy-middleware';

export interface ServiceProxyOptions {
  name: string;
  target: string;
  internalToken: string;
  logger: Logger;
  /** Free Render services can take up to a minute to wake, so allow for that. */
  timeoutMs?: number;
}

/**
 * Forwards /api/<name>/* to the service (mount path stripped), adding the internal token,
 * correlation id and signed actor. Internal tokens and actor headers sent by the client are
 * overwritten or removed.
 */
export function serviceProxy({
  name,
  target,
  internalToken,
  logger,
  timeoutMs = 90_000,
}: ServiceProxyOptions) {
  return createProxyMiddleware<Request, Response>({
    target,
    changeOrigin: true,
    xfwd: true,
    proxyTimeout: timeoutMs,
    timeout: timeoutMs,
    on: {
      proxyReq: (proxyReq: ClientRequest, _req: Request, res: Response) => {
        proxyReq.setHeader(HEADERS.internalToken, internalToken);
        // Only the gateway says who the caller is; credentials stop here.
        for (const header of [
          HEADERS.actor,
          HEADERS.actorSignature,
          HEADERS.apiKey,
          'authorization',
        ]) {
          proxyReq.removeHeader(header);
        }
        const actor = res.locals.actor;
        if (actor) {
          const signed = signActor(actor, internalToken);
          proxyReq.setHeader(HEADERS.actor, signed.header);
          proxyReq.setHeader(HEADERS.actorSignature, signed.signature);
        }
        const correlationId = getCorrelationId();
        if (correlationId) proxyReq.setHeader(HEADERS.correlationId, correlationId);
      },
      error: (err, _req, res) => {
        logger.warn({ err: err.message, service: name }, 'Upstream service unavailable');
        // `res` is a socket for WebSocket upgrades; only answer HTTP responses.
        if ('headersSent' in res && !res.headersSent) {
          res.writeHead(502, { 'content-type': 'application/json' });
          res.end(
            JSON.stringify({
              error: { code: 'SERVICE_UNAVAILABLE', message: `${name} service is unavailable` },
            }),
          );
        }
      },
    },
  });
}
