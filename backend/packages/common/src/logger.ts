import { pino, type Logger, type LoggerOptions } from 'pino';
import { getCorrelationId } from './context.js';

export type { Logger };

export interface LoggerConfig {
  service: string;
  level?: LoggerOptions['level'];
  pretty?: boolean;
}

/** Structured JSON logger. Adds the current correlation id to every line. */
export function createLogger({ service, level = 'info', pretty = false }: LoggerConfig): Logger {
  return pino({
    level,
    base: { service },
    timestamp: pino.stdTimeFunctions.isoTime,
    mixin() {
      const correlationId = getCorrelationId();
      return correlationId ? { correlationId } : {};
    },
    redact: ['req.headers.authorization', 'req.headers.cookie', 'req.headers["x-internal-token"]'],
    ...(pretty ? { transport: { target: 'pino-pretty', options: { singleLine: true } } } : {}),
  });
}
