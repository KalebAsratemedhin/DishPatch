import type { Logger } from '@dishpatch/common';
import type { Db } from '../../infra/db.js';
import type { EventPublisher } from '../../infra/events.js';
import type { LiveOrders } from '../../infra/live.js';
import type { MerchantClient } from '../../infra/merchant.js';

export interface OrdersDeps {
  db: Db;
  events: EventPublisher;
  merchant: MerchantClient;
  live: LiveOrders;
  logger: Logger;
  /** The clock (tests move it). */
  now?: () => Date;
}
