import express, { type Express, type Request } from 'express';
import { pinoHttp } from 'pino-http';
import { getCorrelationId } from '../context.js';
import type { Logger } from '../logger.js';
import {
  attachActor,
  correlationId,
  errorHandler,
  notFoundHandler,
  requireInternalToken,
} from './middleware.js';

export type ReadinessCheck = () => Promise<unknown>;

export interface CreateAppOptions {
  service: string;
  logger: Logger;
  /** Registers the service's routes. */
  routes?: (app: Express) => void;
  /** Dependency checks for GET /ready (database, broker, …). GET /health never touches them. */
  readinessChecks?: Record<string, ReadinessCheck>;
  /**
   * When set, every route except /health and /ready requires this internal token, and the
   * gateway's signed actor header (keyed with the same token) is read into `req.actor`.
   */
  internalToken?: string;
  /** Extra middleware that runs before the internal token check (e.g. CORS in the gateway). */
  beforeAuth?: (app: Express) => void;
  /** Parse JSON bodies (disable in the gateway, which streams bodies to services). */
  parseJson?: boolean;
  /** Paths whose unparsed body is kept in `req.rawBody` (webhooks signed over the exact bytes). */
  rawBodyPaths?: string[];
}

const READINESS_TIMEOUT_MS = 3_000;

async function runCheck(check: ReadinessCheck): Promise<string> {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      check(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('timed out')), READINESS_TIMEOUT_MS);
      }),
    ]);
    return 'ok';
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  } finally {
    clearTimeout(timer);
  }
}

/** Express app with the standard middleware stack every service shares. */
export function createApp(options: CreateAppOptions): Express {
  const { service, logger, routes, readinessChecks = {}, internalToken, beforeAuth } = options;
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1); // Render terminates TLS in front of the service.

  app.use(correlationId());
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => getCorrelationId() ?? String(req.headers['x-request-id'] ?? ''),
      autoLogging: { ignore: (req) => req.url === '/health' || req.url === '/ready' },
    }),
  );

  // Liveness: no dependency checks, so pings (e.g. the gateway's wake-up calls) don't touch the
  // database and keep a free Neon database awake.
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service });
  });

  app.get('/ready', async (_req, res) => {
    const entries = await Promise.all(
      Object.entries(readinessChecks).map(async ([name, check]) => [name, await runCheck(check)]),
    );
    const checks = Object.fromEntries(entries) as Record<string, string>;
    const ready = Object.values(checks).every((result) => result === 'ok');
    res.status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'not_ready', service, checks });
  });

  beforeAuth?.(app);
  if (internalToken) {
    app.use(requireInternalToken(internalToken));
    app.use(attachActor(internalToken));
  }
  if (options.parseJson !== false) {
    app.use(
      express.json({
        limit: '1mb',
        verify: (req: Request, _res, body) => {
          if (options.rawBodyPaths?.includes(req.path)) req.rawBody = body;
        },
      }),
    );
  }

  routes?.(app);

  app.use(notFoundHandler());
  app.use(errorHandler(logger));
  return app;
}
