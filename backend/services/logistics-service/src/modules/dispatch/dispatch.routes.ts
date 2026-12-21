import {
  idParam,
  parseQuery,
  requirePlatformRole,
  requireUser,
  validateBody,
} from '@dishpatch/common';
import {
  assignDeliveryBody,
  completeDeliveryBody,
  dispatchBoardQuery,
  dispatchSettingsBody,
  failDeliveryBody,
  locationBody,
  releaseDeliveryBody,
} from '@dishpatch/contracts';
import { Router, type Request } from 'express';
import type { OpsActor } from '../workforce/deps.js';
import type { Dispatch } from './dispatch.service.js';

const deliveryId = (value: unknown) => idParam(value, 'Delivery not found');

function ops(req: Request): OpsActor {
  const user = requirePlatformRole(req, 'platform_admin', 'ops_dispatcher');
  return { userId: user.userId, name: user.name };
}

/** The courier's jobs: offers, the active delivery's steps, and their location while on shift. */
export function courierDispatchRoutes(dispatch: Dispatch) {
  const router = Router();
  const me = (req: Request) => requireUser(req).userId;

  router.get('/courier/work', async (req, res) => {
    res.set('cache-control', 'no-store');
    res.json(await dispatch.work(me(req)));
  });
  router.put('/courier/location', validateBody(locationBody), async (req, res) => {
    await dispatch.shareLocation(me(req), req.body);
    res.status(204).end();
  });
  router.post('/courier/offers/:id/accept', async (req, res) => {
    res.json(await dispatch.acceptOffer(me(req), idParam(req.params.id, 'Offer not found')));
  });
  router.post('/courier/offers/:id/decline', async (req, res) => {
    res.json(await dispatch.declineOffer(me(req), idParam(req.params.id, 'Offer not found')));
  });
  router.post('/courier/deliveries/:id/arrived-pickup', async (req, res) => {
    res.json(await dispatch.arrivedAtPickup(me(req), deliveryId(req.params.id)));
  });
  router.post('/courier/deliveries/:id/picked-up', async (req, res) => {
    res.json(await dispatch.pickedUp(me(req), deliveryId(req.params.id)));
  });
  router.post('/courier/deliveries/:id/arrived-dropoff', async (req, res) => {
    res.json(await dispatch.arrivedAtDropoff(me(req), deliveryId(req.params.id)));
  });
  router.post('/courier/deliveries/:id/proof/signature', async (req, res) => {
    res.json(await dispatch.signProofUpload(me(req), deliveryId(req.params.id)));
  });
  router.post(
    '/courier/deliveries/:id/complete',
    validateBody(completeDeliveryBody),
    async (req, res) => {
      res.json(await dispatch.complete(me(req), deliveryId(req.params.id), req.body));
    },
  );
  router.post('/courier/deliveries/:id/fail', validateBody(failDeliveryBody), async (req, res) => {
    res.json(await dispatch.fail(me(req), deliveryId(req.params.id), req.body));
  });
  router.post(
    '/courier/deliveries/:id/release',
    validateBody(releaseDeliveryBody),
    async (req, res) => {
      res.json(await dispatch.release(me(req), deliveryId(req.params.id), req.body.note ?? null));
    },
  );
  return router;
}

/** The ops console's dispatch board. Mounted under /ops. */
export function opsDispatchRoutes(dispatch: Dispatch) {
  const router = Router();

  router.get('/dispatch', async (req, res) => {
    ops(req);
    res.set('cache-control', 'no-store');
    res.json(await dispatch.board(parseQuery(dispatchBoardQuery, req.query).zoneId));
  });
  router.get('/dispatch/settings', async (req, res) => {
    ops(req);
    res.json(await dispatch.settings());
  });
  router.put('/dispatch/settings', validateBody(dispatchSettingsBody), async (req, res) => {
    res.json(await dispatch.setSettings(req.body, ops(req)));
  });
  router.get('/deliveries/:id', async (req, res) => {
    ops(req);
    res.json(await dispatch.detail(deliveryId(req.params.id)));
  });
  router.get('/deliveries/:id/candidates', async (req, res) => {
    ops(req);
    res.set('cache-control', 'no-store');
    res.json(await dispatch.candidates(deliveryId(req.params.id)));
  });
  router.post('/deliveries/:id/assign', validateBody(assignDeliveryBody), async (req, res) => {
    res.json(await dispatch.assign(deliveryId(req.params.id), req.body.courierId, ops(req)));
  });
  router.post('/deliveries/:id/unassign', async (req, res) => {
    res.json(await dispatch.unassign(deliveryId(req.params.id), ops(req)));
  });
  router.get('/deliveries/:id/proof', async (req, res) => {
    ops(req);
    res.set('cache-control', 'no-store');
    res.json(await dispatch.proofLink(deliveryId(req.params.id)));
  });
  return router;
}
