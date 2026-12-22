import type { AlertKind, NotificationFeed } from '@dishpatch/contracts';
import type { Prisma } from '../../generated/prisma/client.js';
import type { Db } from '../../infra/db.js';

type Tx = Prisma.TransactionClient;

export interface NewAlert {
  kind: AlertKind;
  title: string;
  body: string;
  orderId?: string;
  deliveryId?: string;
  organizationId: string;
  /** Without one, only people who see the whole organization (its owners) are told. */
  branchId?: string;
}

/** Tells a restaurant's members, and with `ops` also the Dishpatch ops team. */
export async function addAlert(tx: Tx, alert: NewAlert, at: Date, ops?: { body: string }) {
  await tx.alert.create({ data: { ...alert, createdAt: at } });
  if (ops) {
    await tx.alert.create({
      data: { ...alert, body: ops.body, organizationId: null, branchId: null, createdAt: at },
    });
  }
}

/** Whose notifications: one restaurant's (maybe one branch's), or ops'. */
export type FeedScope = { organizationId: string; branchId?: string } | 'ops';

const feedName = (scope: FeedScope) => (scope === 'ops' ? 'ops' : scope.organizationId);
const whereOf = (scope: FeedScope): Prisma.AlertWhereInput =>
  scope === 'ops'
    ? { organizationId: null }
    : {
        organizationId: scope.organizationId,
        ...(scope.branchId ? { branchId: scope.branchId } : {}),
      };

export function createFeeds(db: Db, now: () => Date) {
  return {
    /** The latest notifications, and how many this person hasn't seen. */
    async feed(userId: string, scope: FeedScope): Promise<NotificationFeed> {
      const where = whereOf(scope);
      const read = await db.alertRead.findUnique({
        where: { userId_feed: { userId, feed: feedName(scope) } },
      });
      const [rows, unread] = await Promise.all([
        db.alert.findMany({ where, orderBy: { createdAt: 'desc' }, take: 30 }),
        db.alert.count({
          where: { ...where, ...(read ? { createdAt: { gt: read.readAt } } : {}) },
        }),
      ]);
      return {
        notifications: rows.map((row) => ({
          id: row.id,
          kind: row.kind as AlertKind,
          title: row.title,
          body: row.body,
          orderId: row.orderId,
          deliveryId: row.deliveryId,
          createdAt: row.createdAt.toISOString(),
          read: read !== null && row.createdAt <= read.readAt,
        })),
        unread,
      };
    },

    async markRead(userId: string, scope: FeedScope): Promise<void> {
      const key = { userId, feed: feedName(scope) };
      const readAt = now();
      await db.alertRead.upsert({
        where: { userId_feed: key },
        create: { ...key, readAt },
        update: { readAt },
      });
    },
  };
}
