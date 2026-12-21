import { randomUUID, timingSafeEqual } from 'node:crypto';
import { HEADERS } from '@dishpatch/contracts';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { z } from 'zod';
import { verifyActor } from '../auth/actor.js';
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

/**
 * Reads the gateway's signed actor header into `req.actor`. A header with a bad signature is
 * rejected; no header means a public request (routes that need a caller check for it).
 */
export function attachActor(secret: string): RequestHandler {
  return (req, _res, next) => {
    const header = req.get(HEADERS.actor);
    if (!header) {
      next();
      return;
    }
    const actor = verifyActor(header, req.get(HEADERS.actorSignature) ?? '', secret);
    if (!actor) {
      next(new UnauthorizedError('Invalid actor signature'));
      return;
    }
    req.actor = actor;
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

/** Validates the query string; the parsed value is returned (Express 5's req.query is read-only). */
export function parseQuery<T extends z.ZodType>(schema: T, query: unknown): z.infer<T> {
  const result = schema.safeParse(query);
  if (!result.success) throw new ValidationError(z.treeifyError(result.error));
  return result.data;
}

const uuid = z.uuid();

/** A route's :id parameter, or a 404 when it is not a UUID (it can't name anything then). */
export function idParam(value: unknown, notFoundMessage = 'Not found'): string {
  const parsed = uuid.safeParse(value);
  if (!parsed.success) throw new NotFoundError(notFoundMessage);
  return parsed.data;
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
