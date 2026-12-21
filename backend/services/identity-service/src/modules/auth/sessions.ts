import { AppError, UnauthorizedError, type Logger } from '@dishpatch/common';
import type { Db } from '../../infra/db.js';
import { hashToken, randomToken } from './tokens.js';

/** Revoked session ids, so the gateway stops accepting their access tokens at once. */
export interface SessionDenylist {
  revoke(sessionId: string): Promise<void>;
}

/** A refresh token reused within this window was most likely a concurrent refresh, not theft. */
const ROTATION_GRACE_MS = 30_000;

/** A stored refresh token, whoever owns it (a staff user or a customer). */
interface StoredToken {
  id: string;
  ownerId: string;
  sessionId: string;
  expiresAt: Date;
  revokedAt: Date | null;
  rotatedAt: Date | null;
}

/** Where one kind of account keeps its refresh tokens. */
export interface RefreshTokenStore {
  findByHash(tokenHash: string): Promise<StoredToken | null>;
  /** Marks a token rotated, if it is still live. False when another rotation won. */
  claim(id: string, at: Date): Promise<boolean>;
  create(token: {
    ownerId: string;
    sessionId: string;
    tokenHash: string;
    userAgent?: string;
    expiresAt: Date;
  }): Promise<void>;
  revokeSession(sessionId: string, at: Date): Promise<void>;
  openSessionsOf(ownerId: string): Promise<string[]>;
}

const pick = <
  T extends {
    id: string;
    sessionId: string;
    expiresAt: Date;
    revokedAt: Date | null;
    rotatedAt: Date | null;
  },
>(
  row: T | null,
  ownerId: (row: T) => string,
): StoredToken | null =>
  row && {
    id: row.id,
    ownerId: ownerId(row),
    sessionId: row.sessionId,
    expiresAt: row.expiresAt,
    revokedAt: row.revokedAt,
    rotatedAt: row.rotatedAt,
  };

/** Staff users' refresh tokens. */
export const userTokenStore = (db: Db): RefreshTokenStore => ({
  async findByHash(tokenHash) {
    return pick(await db.refreshToken.findUnique({ where: { tokenHash } }), (r) => r.userId);
  },
  async claim(id, at) {
    const claimed = await db.refreshToken.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: at, rotatedAt: at },
    });
    return claimed.count > 0;
  },
  async create({ ownerId, ...token }) {
    await db.refreshToken.create({ data: { ...token, userId: ownerId } });
  },
  async revokeSession(sessionId, at) {
    await db.refreshToken.updateMany({
      where: { sessionId, revokedAt: null },
      data: { revokedAt: at },
    });
  },
  async openSessionsOf(userId) {
    const rows = await db.refreshToken.findMany({
      where: { userId, revokedAt: null },
      select: { sessionId: true },
      distinct: ['sessionId'],
    });
    return rows.map((row) => row.sessionId);
  },
});

/** Customers' refresh tokens. */
export const customerTokenStore = (db: Db): RefreshTokenStore => ({
  async findByHash(tokenHash) {
    return pick(
      await db.customerRefreshToken.findUnique({ where: { tokenHash } }),
      (r) => r.customerId,
    );
  },
  async claim(id, at) {
    const claimed = await db.customerRefreshToken.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: at, rotatedAt: at },
    });
    return claimed.count > 0;
  },
  async create({ ownerId, ...token }) {
    await db.customerRefreshToken.create({ data: { ...token, customerId: ownerId } });
  },
  async revokeSession(sessionId, at) {
    await db.customerRefreshToken.updateMany({
      where: { sessionId, revokedAt: null },
      data: { revokedAt: at },
    });
  },
  async openSessionsOf(customerId) {
    const rows = await db.customerRefreshToken.findMany({
      where: { customerId, revokedAt: null },
      select: { sessionId: true },
      distinct: ['sessionId'],
    });
    return rows.map((row) => row.sessionId);
  },
});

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
    private readonly store: RefreshTokenStore,
    private readonly denylist: SessionDenylist,
    private readonly ttlDays: number,
    private readonly logger: Logger,
  ) {}

  /** Starts a session (a sign-in) for a user or customer. */
  async start(ownerId: string, userAgent?: string): Promise<IssuedRefreshToken> {
    return this.issue(ownerId, globalThis.crypto.randomUUID(), userAgent);
  }

  /** Swaps a refresh token for a new one in the same session. */
  async rotate(
    refreshToken: string,
    userAgent?: string,
  ): Promise<IssuedRefreshToken & { ownerId: string }> {
    const row = await this.store.findByHash(hashToken(refreshToken));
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
    if (!(await this.store.claim(row.id, new Date(now)))) {
      throw new AppError(401, 'REFRESH_CONFLICT', 'Session was just refreshed elsewhere');
    }
    const issued = await this.issue(row.ownerId, row.sessionId, userAgent);
    return { ...issued, ownerId: row.ownerId };
  }

  /** Signs out the session a refresh token belongs to. Unknown tokens are ignored. */
  async endByToken(refreshToken: string): Promise<void> {
    const row = await this.store.findByHash(hashToken(refreshToken));
    if (row) await this.endSession(row.sessionId);
  }

  /** Signs the account out everywhere (e.g. after a password reset), or everywhere but one. */
  async endAllForUser(ownerId: string, { except }: { except?: string } = {}): Promise<void> {
    for (const sessionId of await this.store.openSessionsOf(ownerId)) {
      if (sessionId !== except) await this.endSession(sessionId);
    }
  }

  async endSession(sessionId: string): Promise<void> {
    await this.store.revokeSession(sessionId, new Date());
    try {
      await this.denylist.revoke(sessionId);
    } catch (err) {
      // Refreshing is already blocked; only the current access token (≤ 15 min) stays valid.
      this.logger.warn({ err, sessionId }, 'Could not add session to the denylist');
    }
  }

  private async issue(
    ownerId: string,
    sessionId: string,
    userAgent?: string,
  ): Promise<IssuedRefreshToken> {
    const refreshToken = randomToken();
    const expiresAt = new Date(Date.now() + this.ttlDays * 86_400_000);
    await this.store.create({
      ownerId,
      sessionId,
      tokenHash: hashToken(refreshToken),
      userAgent: userAgent?.slice(0, 300),
      expiresAt,
    });
    return { sessionId, refreshToken, expiresAt };
  }
}
