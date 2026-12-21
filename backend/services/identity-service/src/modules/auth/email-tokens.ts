import type { EmailTokenPurpose, Prisma } from '../../generated/prisma/client.js';
import type { Db } from '../../infra/db.js';
import { hashToken, randomToken } from './tokens.js';

export const EMAIL_TOKEN_TTL_MS: Record<EmailTokenPurpose, number> = {
  verify_email: 3 * 86_400_000,
  reset_password: 60 * 60_000,
};

/** Creates a single-use token; earlier unused tokens for the same purpose stop working. */
export async function createEmailToken(
  db: Db | Prisma.TransactionClient,
  userId: string,
  purpose: EmailTokenPurpose,
): Promise<string> {
  const token = randomToken();
  await db.emailToken.deleteMany({ where: { userId, purpose, usedAt: null } });
  await db.emailToken.create({
    data: {
      userId,
      purpose,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + EMAIL_TOKEN_TTL_MS[purpose]),
    },
  });
  return token;
}

/** Marks a token used and returns its user, or null if it is unknown, used or expired. */
export async function consumeEmailToken(
  tx: Prisma.TransactionClient,
  purpose: EmailTokenPurpose,
  token: string,
): Promise<string | null> {
  const row = await tx.emailToken.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!row || row.purpose !== purpose || row.usedAt || row.expiresAt.getTime() <= Date.now()) {
    return null;
  }
  const used = await tx.emailToken.updateMany({
    where: { id: row.id, usedAt: null },
    data: { usedAt: new Date() },
  });
  return used.count === 1 ? row.userId : null;
}
