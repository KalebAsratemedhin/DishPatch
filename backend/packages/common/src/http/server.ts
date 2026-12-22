import type { Server } from 'node:http';
import type { Express } from 'express';
import type { Logger } from '../logger.js';

export type ShutdownHook = () => Promise<unknown> | unknown;

export interface StartServerOptions {
  port: number;
  logger: Logger;
  /** Run in order after the server stops accepting connections (close consumers, DB, …). */
  onShutdown?: ShutdownHook[];
  shutdownTimeoutMs?: number;
}

/** Starts the HTTP server and shuts down gracefully on SIGTERM / SIGINT. */
export function startServer(app: Express, options: StartServerOptions): Server {
  const { port, logger, onShutdown = [], shutdownTimeoutMs = 10_000 } = options;
  const server = app.listen(port, () => logger.info({ port }, 'Listening'));

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down');

    const forceExit = setTimeout(() => {
      logger.error('Shutdown timed out, forcing exit');
      process.exit(1);
    }, shutdownTimeoutMs);
    forceExit.unref();

    // Event streams never end by themselves: cut what's still open, so the hooks get to run.
    const cutStreams = setTimeout(() => server.closeAllConnections(), shutdownTimeoutMs / 3);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    clearTimeout(cutStreams);
    for (const hook of onShutdown) {
      try {
        await hook();
      } catch (err) {
        logger.error({ err }, 'Shutdown hook failed');
      }
    }
    logger.info('Shutdown complete');
    process.exit(0);
  };

  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  process.once('SIGINT', () => void shutdown('SIGINT'));
  return server;
}
