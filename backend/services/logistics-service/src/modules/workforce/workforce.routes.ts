import {
  idParam,
  parseQuery,
  requirePlatformRole,
  requireUser,
  validateBody,
} from '@dishpatch/common';
import {
  assignCourierBody,
  availabilityBody,
  courierApplicationBody,
  courierTransitionBody,
  documentBody,
  documentReviewBody,
  generateWeekBody,
  listCouriersQuery,
  listShiftsQuery,
  opsNotesBody,
  publishShiftsBody,
  shiftBody,
  shiftTemplateBody,
  updateCourierProfileBody,
  updateShiftBody,
  zoneBody,
} from '@dishpatch/contracts';
import { Router, type Request } from 'express';
import { z } from 'zod';
import type { CouriersService } from './couriers.service.js';
import type { OpsActor } from './deps.js';
import type { ShiftsService } from './shifts.service.js';

const shiftId = (value: unknown) => idParam(value, 'Shift not found');
const courierId = (value: unknown) => idParam(value, 'Courier not found');

/** Dishpatch operations staff. */
function ops(req: Request): OpsActor {
  const user = requirePlatformRole(req, 'platform_admin', 'ops_dispatcher');
  return { userId: user.userId, name: user.name };
}

/** Applicants and couriers (any signed-in user; their courier record decides the rest). */
export function courierRoutes(couriers: CouriersService, shifts: ShiftsService) {
  const router = Router();
  const me = (req: Request) => requireUser(req).userId;

  // Where couriers can work: the application form lists these.
  router.get('/zones', async (req, res) => {
    requireUser(req);
    res.json(await shifts.zones({ activeOnly: true }));
  });

  router.post('/courier/application', validateBody(courierApplicationBody), async (req, res) => {
    res.status(201).json(await couriers.apply(requireUser(req), req.body));
  });
  router.get('/courier/me', async (req, res) => {
    res.json(await couriers.mine(me(req)));
  });
  router.patch('/courier/me', validateBody(updateCourierProfileBody), async (req, res) => {
    res.json(await couriers.updateProfile(me(req), req.body));
  });
  router.post('/courier/me/documents/signature', async (req, res) => {
    res.json(await couriers.signDocumentUpload(me(req)));
  });
  router.post('/courier/me/documents', validateBody(documentBody), async (req, res) => {
    res.status(201).json(await couriers.addDocument(me(req), req.body));
  });
  router.get('/courier/me/documents/:id/link', async (req, res) => {
    res.set('cache-control', 'no-store');
    res.json(
      await couriers.documentLink(idParam(req.params.id, 'Document not found'), {
        userId: me(req),
        ops: false,
      }),
    );
  });

  router.get('/courier/home', async (req, res) => {
    res.json(await shifts.home(me(req)));
  });
  router.post('/courier/shifts/:id/signup', async (req, res) => {
    res.json(await shifts.signUp(me(req), shiftId(req.params.id)));
  });
  router.delete('/courier/shifts/:id/signup', async (req, res) => {
    res.json(await shifts.drop(me(req), shiftId(req.params.id)));
  });
  router.post('/courier/shifts/:id/clock-in', async (req, res) => {
    res.json(await shifts.clockIn(me(req), shiftId(req.params.id)));
  });
  router.post('/courier/clock-out', async (req, res) => {
    res.json(await shifts.clockOut(me(req)));
  });
  router.put('/courier/availability', validateBody(availabilityBody), async (req, res) => {
    res.json(await shifts.setAvailability(me(req), req.body));
  });
  return router;
}

/** The ops console's workforce screens. Mounted under /ops. */
export function opsRoutes(couriers: CouriersService, shifts: ShiftsService) {
  const router = Router();

  router.get('/stats', async (req, res) => {
    ops(req);
    res.json(await couriers.stats());
  });

  router.get('/couriers', async (req, res) => {
    ops(req);
    res.json(await couriers.list(parseQuery(listCouriersQuery, req.query)));
  });
  router.get('/couriers/:id', async (req, res) => {
    ops(req);
    res.json(await couriers.detail(courierId(req.params.id)));
  });
  router.post(
    '/couriers/:id/transitions',
    validateBody(courierTransitionBody),
    async (req, res) => {
      res.json(await couriers.transition(ops(req), courierId(req.params.id), req.body));
    },
  );
  router.put('/couriers/:id/notes', validateBody(opsNotesBody), async (req, res) => {
    ops(req);
    res.json(await couriers.setOpsNotes(courierId(req.params.id), req.body.opsNotes));
  });
  router.put('/documents/:id/review', validateBody(documentReviewBody), async (req, res) => {
    res.json(
      await couriers.reviewDocument(
        ops(req),
        idParam(req.params.id, 'Document not found'),
        req.body,
      ),
    );
  });
  router.get('/documents/:id/link', async (req, res) => {
    const actor = ops(req);
    res.set('cache-control', 'no-store');
    res.json(
      await couriers.documentLink(idParam(req.params.id, 'Document not found'), {
        userId: actor.userId,
        ops: true,
      }),
    );
  });

  router.get('/zones', async (req, res) => {
    ops(req);
    res.json(await shifts.zones({ activeOnly: false }));
  });
  router.post('/zones', validateBody(zoneBody), async (req, res) => {
    ops(req);
    res.status(201).json(await shifts.createZone(req.body));
  });
  router.put('/zones/:id', validateBody(zoneBody), async (req, res) => {
    ops(req);
    res.json(await shifts.updateZone(idParam(req.params.id, 'Zone not found'), req.body));
  });

  router.get('/shift-templates', async (req, res) => {
    ops(req);
    const { zoneId } = parseQuery(z.object({ zoneId: z.uuid().optional() }), req.query);
    res.json(await shifts.templates(zoneId));
  });
  router.post('/shift-templates', validateBody(shiftTemplateBody), async (req, res) => {
    ops(req);
    res.status(201).json(await shifts.createTemplate(req.body));
  });
  router.put('/shift-templates/:id', validateBody(shiftTemplateBody), async (req, res) => {
    ops(req);
    res.json(await shifts.updateTemplate(idParam(req.params.id, 'Template not found'), req.body));
  });
  router.delete('/shift-templates/:id', async (req, res) => {
    ops(req);
    await shifts.deleteTemplate(idParam(req.params.id, 'Template not found'));
    res.status(204).end();
  });

  router.get('/shifts', async (req, res) => {
    ops(req);
    res.json(await shifts.list(parseQuery(listShiftsQuery, req.query)));
  });
  router.post('/shifts', validateBody(shiftBody), async (req, res) => {
    ops(req);
    res.status(201).json(await shifts.create(req.body));
  });
  router.post('/shifts/generate', validateBody(generateWeekBody), async (req, res) => {
    ops(req);
    res.json(await shifts.generateWeek(req.body));
  });
  router.post('/shifts/publish', validateBody(publishShiftsBody), async (req, res) => {
    ops(req);
    res.json(await shifts.publish(req.body.shiftIds));
  });
  router.put('/shifts/:id', validateBody(updateShiftBody), async (req, res) => {
    ops(req);
    res.json(await shifts.update(shiftId(req.params.id), req.body));
  });
  router.post('/shifts/:id/cancel', async (req, res) => {
    ops(req);
    res.json(await shifts.cancel(shiftId(req.params.id)));
  });
  router.delete('/shifts/:id', async (req, res) => {
    ops(req);
    await shifts.remove(shiftId(req.params.id));
    res.status(204).end();
  });
  router.post('/shifts/:id/assignments', validateBody(assignCourierBody), async (req, res) => {
    ops(req);
    res.status(201).json(await shifts.assign(shiftId(req.params.id), req.body.courierId));
  });
  router.delete('/shifts/:id/assignments/:courierId', async (req, res) => {
    ops(req);
    res.json(await shifts.unassign(shiftId(req.params.id), courierId(req.params.courierId)));
  });
  return router;
}
