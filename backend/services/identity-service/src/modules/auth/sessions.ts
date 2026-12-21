import { AppError, UnauthorizedError, type Logger } from '@dishpatch/common';
import type { Db } from '../../infra/db.js';
import { hashToken, randomToken } from './tokens.js';

/** Revoked session ids, so the gateway stops accepting their access tokens at once. */
export interface SessionDenylist {
  revoke(sessionId: string): Promise<void>;
}

/** A refresh token reused within this window was most likely a concurrent refresh, not theft. */
const ROTATION_GRACE_MS = 30_000;

export interface IssuedRefreshToken {
  sessionId: string;
  refreshToken: string;
  expiresAt: Date;
}

/**
 * Refresh tokens: opaque, stored hashed, rotated on every use. Reusing a rotated-out token (after
 * a short grace period) means it leaked, so the whole session is revoked.
 */
export class Sessions {
  constructor(
    private readonly db: Db,
    private readonly denylist: SessionDenylist,
    private readonly ttlDays: number,
    private readonly logger: Logger,
  ) {}

  /** Starts a session (a sign-in). */
  async start(userId: string, userAgent?: string): Promise<IssuedRefreshToken> {
    return this.issue(userId, globalThis.crypto.randomUUID(), userAgent);
  }

  /** Swaps a refresh token for a new one in the same session. */
  async rotate(
    refreshToken: string,
    userAgent?: string,
  ): Promise<IssuedRefreshToken & { userId: string }> {
    const row = await this.db.refreshToken.findUnique({
      where: { tokenHash: hashToken(refreshToken) },
    });
    if (!row) throw new UnauthorizedError('Session not found');

    const now = Date.now();
    if (row.revokedAt) {
      if (row.rotatedAt && now - row.rotatedAt.getTime() < ROTATION_GRACE_MS) {
        throw new AppError(401, 'REFRESH_CONFLICT', 'Session was just refreshed elsewhere');
      }
      if (row.rotatedAt) {
        this.logger.warn({ sessionId: row.sessionId }, 'Rotated refresh token reused');
        await this.endSession(row.sessionId);
      }
      throw new UnauthorizedError('Session has ended');
    }
    if (row.expiresAt.getTime() <= now) throw new UnauthorizedError('Session has expired');

    // Claim the token atomically: of two concurrent rotations, only one wins.
    const claimed = await this.db.refreshToken.updateMany({
      where: { id: row.id, revokedAt: null },
      data: { revokedAt: new Date(now), rotatedAt: new Date(now) },
    });
    if (claimed.count === 0) {
      throw new AppError(401, 'REFRESH_CONFLICT', 'Session was just refreshed elsewhere');
    }
    const issued = await this.issue(row.userId, row.sessionId, userAgent);
    return { ...issued, userId: row.userId };
  }

  /** Signs out the session a refresh token belongs to. Unknown tokens are ignored. */
  async endByToken(refreshToken: string): Promise<void> {
    const row = await this.db.refreshToken.findUnique({
      where: { tokenHash: hashToken(refreshToken) },
      select: { sessionId: true },
    });
    if (row) await this.endSession(row.sessionId);
  }

  /** Signs the user out everywhere (e.g. after a password reset). */
  async endAllForUser(userId: string): Promise<void> {
    const sessions = await this.db.refreshToken.findMany({
      where: { userId, revokedAt: null },
      select: { sessionId: true },
      distinct: ['sessionId'],
    });
    for (const { sessionId } of sessions) await this.endSession(sessionId);
  }

  async endSession(sessionId: string): Promise<void> {
    await this.db.refreshToken.updateMany({
      where: { sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    try {
      await this.denylist.revoke(sessionId);
    } catch (err) {
      // Refreshing is already blocked; only the current access token (≤ 15 min) stays valid.
      this.logger.warn({ err, sessionId }, 'Could not add session to the denylist');
    }
  }

  private async issue(
    userId: string,
    sessionId: string,
    userAgent?: string,
  ): Promise<IssuedRefreshToken> {
    const refreshToken = randomToken();
    const expiresAt = new Date(Date.now() + this.ttlDays * 86_400_000);
    await this.db.refreshToken.create({
      data: {
        userId,
        sessionId,
        tokenHash: hashToken(refreshToken),
        userAgent: userAgent?.slice(0, 300),
        expiresAt,
      },
    });
    return { sessionId, refreshToken, expiresAt };
  }
}
