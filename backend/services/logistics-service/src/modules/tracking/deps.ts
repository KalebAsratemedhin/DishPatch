import type { Logger } from '@dishpatch/common';
import type { Db } from '../../infra/db.js';
import type { LiveDeliveries } from '../../infra/live.js';
import type { CourierLocations } from '../../infra/locations.js';
import type { Dispatch } from '../dispatch/index.js';

export interface TrackingDeps {
  db: Db;
  dispatch: Dispatch;
  live: LiveDeliveries;
  locations: CourierLocations;
  logger: Logger;
  now?: () => Date;
}
