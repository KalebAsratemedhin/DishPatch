import type { Redis } from '@dishpatch/cache';
import type { Logger } from '@dishpatch/common';
import type { Db } from '../../infra/db.js';
import type { MerchantClient } from '../../infra/merchant.js';

export interface AnalyticsDeps {
  db: Db;
  merchant: MerchantClient;
  /** Keeps finished reports for a minute. */
  redis: Redis;
  logger: Logger;
  now?: () => Date;
}
