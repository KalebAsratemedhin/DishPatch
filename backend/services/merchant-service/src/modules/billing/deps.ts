import type { Logger } from '@dishpatch/common';
import type { Db } from '../../infra/db.js';
import type { EventPublisher } from '../../infra/events.js';
import type { Payments } from '../../infra/payments.js';

/** What billing asks the other modules about an organization. */
export interface OrganizationInfo {
  /** Its name and its owners' addresses, for invoices; null when it doesn't exist. */
  contact(organizationId: string): Promise<{ name: string; ownerEmails: string[] } | null>;
  branchCount(organizationId: string): Promise<number>;
  menuItemCount(organizationId: string): Promise<number>;
}

/** Drops other services' cached copy of what an organization may use. */
export interface EntitlementsCache {
  forget(organizationId: string): Promise<void>;
}

export interface BillingDeps {
  db: Db;
  events: EventPublisher;
  logger: Logger;
  payments: Payments;
  organizations: OrganizationInfo;
  entitlementsCache: EntitlementsCache;
  /** Frontend URL, where Stripe sends people back to. */
  appUrl: string;
  /** The clock (tests move it). */
  now?: () => Date;
}
