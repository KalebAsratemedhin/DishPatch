import type { AccountMessage } from '../../generated/prisma/client.js';
import type { NotificationsDeps } from './deps.js';
import { backoff, BATCH, LEASE_MS, MAX_ATTEMPTS } from './sender.js';

/** Sends the emails Dishpatch writes to owners. They were rendered when queued. */
export function createAccountSender({
  db,
  mailer,
  logger,
  now,
}: NotificationsDeps & { now: () => Date }) {
  /** Takes due messages; several instances never take the same one. */
  const claim = (at: Date) => db.$queryRaw<{ id: string }[]>`
    UPDATE "notifications"."account_messages"
    SET status = 'sending', attempts = attempts + 1,
        next_attempt_at = ${new Date(at.getTime() + LEASE_MS)}
    WHERE id IN (
      SELECT id FROM "notifications"."account_messages"
      WHERE status IN ('queued', 'sending') AND next_attempt_at <= ${at}
      ORDER BY next_attempt_at
      LIMIT ${BATCH}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id`;

  async function send(m: AccountMessage): Promise<boolean> {
    let data;
    try {
      const { recipient: to, subject, text, html } = m;
      const sent = await mailer.send({ to, subject, text, html });
      data = {
        status: 'sent' as const,
        providerId: sent?.messageId ?? null,
        error: null,
        sentAt: now(),
      };
    } catch (err) {
      const error = err instanceof Error ? err.message.slice(0, 500) : String(err);
      logger.warn({ err: error, messageId: m.id, attempts: m.attempts }, 'Billing email not sent');
      data = {
        status: m.attempts >= MAX_ATTEMPTS ? ('failed' as const) : ('queued' as const),
        error,
        nextAttemptAt: new Date(now().getTime() + backoff(m.attempts)),
      };
    }
    await db.accountMessage.update({ where: { id: m.id }, data });
    return data.status === 'sent';
  }

  /** Sends everything due now. Returns how many went out. */
  return async function run(): Promise<number> {
    let sent = 0;
    for (;;) {
      const ids = (await claim(now())).map((r) => r.id);
      const batch = await db.accountMessage.findMany({ where: { id: { in: ids } } });
      for (const m of batch) if (await send(m)) sent += 1;
      if (batch.length < BATCH) return sent;
    }
  };
}
