import { idParam, requirePlatformRole, requireUser, validateBody } from '@dishpatch/common';
import { locationBody } from '@dishpatch/contracts';
import { Router } from 'express';
import type { Tracking } from './tracking.service.js';

const HEARTBEAT_MS = 20_000;
/** Every this many heartbeats the whole view is sent again, in case a push was missed. */
const REFRESH_EVERY = 3;

/** For customers: no sign-in, the token in the link is the permission. */
export function publicTrackingRoutes(tracking: Tracking) {
  const router = Router();

  router.get('/:token', async (req, res) => {
    const { view } = await tracking.follow(req.params.token);
    res.set('cache-control', 'no-store').json(view);
  });

  /** Live updates (Server-Sent Events): `tracking` (the whole view) and `position`. */
  router.get('/:token/stream', async (req, res) => {
    const { token } = req.params;
    // Unknown and expired links get a normal error response.
    const { deliveryId } = await tracking.follow(token);

    let closed = false;
    const send = (event: string, data: unknown) => {
      if (!closed) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    // One read at a time, in order; the link expiring ends the stream.
    let queue: Promise<void> = Promise.resolve();
    const refresh = () => {
      queue = queue.then(async () => {
        if (closed) return;
        try {
          send('tracking', (await tracking.follow(token)).view);
        } catch {
          res.end();
        }
      });
      return queue;
    };

    // Before the first read, so nothing falls in between.
    const unsubscribe = await tracking.subscribe(deliveryId, (update) => {
      if (update.type === 'position') send('position', update.position);
      else void refresh();
    });
    let beats = 0;
    const heartbeat = setInterval(() => {
      beats += 1;
      if (beats % REFRESH_EVERY === 0) void refresh();
      else res.write(': ping\n\n');
    }, HEARTBEAT_MS);
    const stop = () => {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      unsubscribe();
    };
    res.on('close', stop);
    if (res.destroyed) return stop();

    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      // Stops proxies (nginx-style) buffering the stream.
      'x-accel-buffering': 'no',
    });
    res.write('retry: 3000\n\n');
    await refresh();
  });

  return router;
}

export function courierTrackingRoutes(tracking: Tracking) {
  const router = Router();
  router.put('/courier/location', validateBody(locationBody), async (req, res) => {
    await tracking.record(requireUser(req).userId, req.body);
    res.status(204).end();
  });
  return router;
}

/** Mounted under /ops. */
export function opsTrackingRoutes(tracking: Tracking) {
  const router = Router();
  router.get('/deliveries/:id/trail', async (req, res) => {
    requirePlatformRole(req, 'platform_admin', 'ops_dispatcher');
    res.set('cache-control', 'no-store');
    res.json(await tracking.trailOf(idParam(req.params.id, 'Delivery not found')));
  });
  return router;
}
