import type { Actor } from '@dishpatch/contracts';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** The caller, from the gateway's signed actor header. Absent on public routes. */
      actor?: Actor;
    }
  }
}

export {};
