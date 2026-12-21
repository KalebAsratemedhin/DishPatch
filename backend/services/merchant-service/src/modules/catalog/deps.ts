import type { Logger } from '@dishpatch/common';
import type { Db } from '../../infra/db.js';
import type { EventPublisher } from '../../infra/events.js';
import type { ImageStore } from '../../infra/images.js';
import type { MenuCache } from '../../infra/menu-cache.js';
import type { BranchDirectory } from '../organization/index.js';

export interface CatalogDeps {
  db: Db;
  events: EventPublisher;
  logger: Logger;
  menuCache: MenuCache;
  images: ImageStore;
  /** Branches come from the organization module. */
  branches: BranchDirectory;
  /** The clock (tests move it). */
  now?: () => Date;
}
