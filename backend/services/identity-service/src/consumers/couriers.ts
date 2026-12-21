import { courierActivated, type EventEnvelope } from '@dishpatch/contracts';
import { handleOnce } from '@dishpatch/messaging';
import type { Db } from '../infra/db.js';

/**
 * An approved courier gets the `courier` platform role, which opens the courier app. Accounts
 * that already hold a platform role (Dishpatch staff) keep theirs. The user's next token refresh
 * (within 15 minutes, or at once when the courier app asks) carries the new role.
 */
export async function onCourierActivated(db: Db, event: EventEnvelope): Promise<boolean> {
  const { userId } = courierActivated.payload.parse(event.payload);
  const handled = await handleOnce(db, 'identity.courier-activated', event.eventId, (tx) =>
    tx.user.updateMany({
      where: { id: userId, platformRole: null },
      data: { platformRole: 'courier' },
    }),
  );
  return handled.processed && handled.result.count > 0;
}
