import type { Logger, Mailer } from '@dishpatch/common';
import type { Db } from '../../infra/db.js';
import type { EventPublisher } from '../../infra/events.js';
import type { MerchantClient } from '../../infra/merchant.js';

export interface NotificationsDeps {
  db: Db;
  events: EventPublisher;
  merchant: MerchantClient;
  mailer: Mailer;
  /** The frontend, where tracking pages are. */
  appUrl: string;
  /** Expected in the email webhook's address; undefined turns the webhook off. */
  webhookSecret?: string;
  logger: Logger;
  now?: () => Date;
}
