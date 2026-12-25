import type { Logger, Mailer } from '@dishpatch/common';
import type { Db } from '../../infra/db.js';
import type { EventPublisher } from '../../infra/events.js';
import type { Billing } from '../billing/index.js';
import type { Geocoder } from '../../infra/geocoder.js';
import type { ImageStore } from '../../infra/images.js';

/** Drops the gateway's cached copy of a membership so a change applies at once. */
export interface MembershipCache {
  forget(userId: string, organizationId: string): Promise<void>;
}

export interface OrganizationDeps {
  db: Db;
  events: EventPublisher;
  geocoder: Geocoder;
  mailer: Mailer;
  images: ImageStore;
  membershipCache: MembershipCache;
  logger: Logger;
  /** Frontend URL, for links in emails. */
  appUrl: string;
  /** Starts new organizations' subscriptions and holds them to their plan's limits. */
  billing: Pick<Billing, 'start' | 'assertRoomFor' | 'plans' | 'paymentAccountOf'>;
  /** Called after a branch's details or hours change (e.g. to drop its cached menu). */
  onBranchChanged?: (branchId: string) => Promise<void>;
}
