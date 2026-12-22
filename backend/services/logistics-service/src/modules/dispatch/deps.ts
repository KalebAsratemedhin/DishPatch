import type { Logger } from '@dishpatch/common';
import type { DocumentStore } from '../../infra/documents.js';
import type { Db } from '../../infra/db.js';
import type { EventPublisher } from '../../infra/events.js';
import type { LiveDeliveries } from '../../infra/live.js';
import type { CourierLocations, Locks } from '../../infra/locations.js';
import type { MerchantClient } from '../../infra/merchant.js';
import type { Routing } from '../../infra/routing.js';

export interface DispatchDeps {
  db: Db;
  events: EventPublisher;
  documents: DocumentStore;
  routing: Routing;
  merchant: MerchantClient;
  locations: CourierLocations;
  locks: Locks;
  /** Tells open tracking pages when a delivery changes. */
  live: LiveDeliveries;
  logger: Logger;
  now?: () => Date;
}
