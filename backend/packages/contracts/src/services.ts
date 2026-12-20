/** Backend services behind the gateway. The gateway routes /api/<name>/* to each one. */
export const BACKEND_SERVICES = ['identity', 'merchant', 'order', 'logistics', 'insights'] as const;

export type BackendService = (typeof BACKEND_SERVICES)[number];
