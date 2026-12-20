import { randomUUID, timingSafeEqual } from 'node:crypto';
import { HEADERS } from '@dishpatch/contracts';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { z } from 'zod';
import { runWithContext } from '../context.js';
import { AppError, NotFoundError, UnauthorizedError, ValidationError } from '../errors.js';
import type { Logger } from '../logger.js';

/** Reuses the caller's correlation id (or creates one) and exposes it to logs and outgoing calls. */
export function correlationId(): RequestHandler {
  return (req, res, next) => {
    const incoming = req.get(HEADERS.correlationId);
    const id = incoming && incoming.length <= 128 ? incoming : randomUUID();
    res.setHeader(HEADERS.correlationId, id);
    runWithContext({ correlationId: id }, next);
  };
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Rejects requests without the shared internal token. On free Render every service has a public
 * URL, so this is what keeps backend services reachable only through the gateway.
 */
export function requireInternalToken(token: string): RequestHandler {
  return (req, _res, next) => {
    const provided = req.get(HEADERS.internalToken);
    if (!provided || !safeEqual(provided, token)) {
      next(new UnauthorizedError('Missing or invalid internal token'));
      return;
    }
    next();
  };
}

/** Validates and replaces `req.body` with the parsed value. */
export function validateBody(schema: z.ZodType): RequestHandler {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      next(new ValidationError(z.treeifyError(result.error)));
      return;
    }
    req.body = result.data;
    next();
  };
}

export function notFoundHandler(): RequestHandler {
  return (req, _res, next) => next(new NotFoundError(`No route for ${req.method} ${req.path}`));
}

export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (err: unknown, _req, res, _next) => {
    if (err instanceof AppError) {
      if (err.status >= 500) logger.error({ err }, err.message);
      res.status(err.status).json({
        error: { code: err.code, message: err.message, details: err.details },
      });
      return;
    }

    // Body parser errors (malformed JSON, payload too large) carry an HTTP status.
    const status = (err as { status?: number }).status;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      res.status(status).json({ error: { code: 'BAD_REQUEST', message: (err as Error).message } });
      return;
    }

    logger.error({ err }, 'Unhandled error');
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Something went wrong' } });
  };
}
