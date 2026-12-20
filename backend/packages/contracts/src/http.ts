/** Headers shared by the gateway and services. */
export const HEADERS = {
  correlationId: 'x-correlation-id',
  /** Shared secret proving a request comes from the gateway or another service. */
  internalToken: 'x-internal-token',
} as const;
