import {
  DEFAULT_NOTIFICATION_SETTINGS,
  notificationSettingsBody,
  type NotificationSettings,
} from '@dishpatch/contracts';
import type { Prisma } from '../../generated/prisma/client.js';

/** A restaurant's email settings, or the defaults. */
export async function settingsFor(
  db: Prisma.TransactionClient,
  organizationId: string,
): Promise<NotificationSettings> {
  const row = await db.notificationSettings.findUnique({ where: { organizationId } });
  const parsed = row ? notificationSettingsBody.safeParse(row.settings) : null;
  return parsed?.success ? parsed.data : DEFAULT_NOTIFICATION_SETTINGS;
}
