import { validateBody } from '@dishpatch/common';
import { createEvent, systemPing } from '@dishpatch/contracts';
import { Router } from 'express';
import { z } from 'zod';
import { SERVICE } from '../../service.js';
import type { EventPublisher } from '../../infra/events.js';

/** Development-only routes for checking the event pipeline end to end. */
export function devRoutes(events: EventPublisher): Router {
  const router = Router();

  router.post(
    '/ping',
    validateBody(z.object({ message: z.string().min(1).default('ping') })),
    async (req, res) => {
      const event = createEvent(systemPing, { message: req.body.message }, { producer: SERVICE });
      await events.publish([event]);
      res.status(202).json({ eventId: event.eventId, type: event.type });
    },
  );

  return router;
}
