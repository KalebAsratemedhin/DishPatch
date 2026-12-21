import type { Logger, Mailer } from '@dishpatch/common';
import type { Db } from '../../infra/db.js';
import type { EventPublisher } from '../../infra/events.js';
import type { Geocoder } from '../../infra/geocoder.js';

/** Drops the gateway's cached copy of a membership so a change applies at once. */
export interface MembershipCache {
  forget(userId: string, organizationId: string): Promise<void>;
}

export interface OrganizationDeps {
  db: Db;
  events: EventPublisher;
  geocoder: Geocoder;
  mailer: Mailer;
  membershipCache: MembershipCache;
  logger: Logger;
  /** Frontend URL, for links in emails. */
  appUrl: string;
}
