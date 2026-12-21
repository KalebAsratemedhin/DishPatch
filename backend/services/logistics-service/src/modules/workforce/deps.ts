import type { Logger } from '@dishpatch/common';
import type { DocumentStore } from '../../infra/documents.js';
import type { Db } from '../../infra/db.js';
import type { EventPublisher } from '../../infra/events.js';

export interface WorkforceDeps {
  db: Db;
  events: EventPublisher;
  documents: DocumentStore;
  logger: Logger;
  /** Told when a courier comes free, so waiting deliveries are offered at once. */
  dispatch?: { kick(): void };
  now?: () => Date;
}

/** Who made an ops change, for the audit trail. */
export interface OpsActor {
  userId: string;
  name: string;
}
