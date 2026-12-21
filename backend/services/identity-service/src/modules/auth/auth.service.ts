import {
  ConflictError,
  UnauthorizedError,
  ValidationError,
  type Email,
  type Logger,
  type Mailer,
} from '@dishpatch/common';
import {
  createEvent,
  userRegistered,
  type loginBody,
  type registerBody,
  type UserProfile,
} from '@dishpatch/contracts';
import type { z } from 'zod';
import type { User } from '../../generated/prisma/client.js';
import type { Db } from '../../infra/db.js';
import { addToOutbox, type EventPublisher } from '../../infra/events.js';
import { SERVICE } from '../../service.js';
import { consumeEmailToken, createEmailToken } from './email-tokens.js';
import { passwordResetEmail, verificationEmail } from './emails.js';
import { burnPasswordCheck, hashPassword, verifyPassword } from './passwords.js';
import type { IssuedRefreshToken, Sessions } from './sessions.js';
import type { AuthSettings } from './settings.js';
import { issueAccessToken, toProfile } from './tokens.js';

export type RegisterInput = z.output<typeof registerBody>;
export type LoginInput = z.output<typeof loginBody>;

export interface AuthServiceDeps {
  db: Db;
  sessions: Sessions;
  mailer: Mailer;
  events: EventPublisher;
  settings: AuthSettings;
  logger: Logger;
}

/** A started or refreshed session: the access token, and the refresh token for the cookie. */
export interface SignedIn {
  user: UserProfile;
  accessToken: string;
  refresh: IssuedRefreshToken;
}

const isUniqueViolation = (err: unknown) => (err as { code?: string }).code === 'P2002';

/** Sign-up, sign-in, sessions, password reset and email verification. */
export function createAuthService({
  db,
  sessions,
  mailer,
  events,
  settings,
  logger,
}: AuthServiceDeps) {
  async function signedIn(user: User, refresh: IssuedRefreshToken): Promise<SignedIn> {
    const accessToken = await issueAccessToken(
      user,
      refresh.sessionId,
      settings.jwtSecret,
      settings.accessTokenTtlSeconds,
    );
    return { user: toProfile(user), accessToken, refresh };
  }

  /** Emails never fail the request: the user can ask for another one. */
  async function sendEmail(email: Email) {
    try {
      await mailer.send(email);
    } catch (err) {
      logger.error({ err, subject: email.subject }, 'Could not send email');
    }
  }

  async function existingUser(userId: string) {
    const user = await db.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedError('Account no longer exists');
    return user;
  }

  return {
    /** Creates the account, emails a verification link and signs the user in. */
    async register(input: RegisterInput, userAgent?: string): Promise<SignedIn> {
      const passwordHash = await hashPassword(input.password);
      let created: { user: User; token: string };
      try {
        created = await db.$transaction(async (tx) => {
          const user = await tx.user.create({
            data: { email: input.email, name: input.name, passwordHash },
          });
          const token = await createEmailToken(tx, user.id, 'verify_email');
          await addToOutbox(tx, [
            createEvent(
              userRegistered,
              { userId: user.id, email: user.email, name: user.name },
              { producer: SERVICE },
            ),
          ]);
          return { user, token };
        });
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new ConflictError('An account with this email already exists');
        }
        throw err;
      }
      events.notify();
      const { user, token } = created;
      await sendEmail(verificationEmail(settings.appUrl, user.email, user.name, token));
      return signedIn(user, await sessions.start(user.id, userAgent));
    },

    async login(input: LoginInput, userAgent?: string): Promise<SignedIn> {
      const user = await db.user.findUnique({ where: { email: input.email } });
      if (!user) {
        // Take as long as a real check, so timing doesn't reveal which emails have accounts.
        await burnPasswordCheck(input.password);
        throw new UnauthorizedError('Email or password is incorrect');
      }
      if (!(await verifyPassword(user.passwordHash, input.password))) {
        throw new UnauthorizedError('Email or password is incorrect');
      }
      return signedIn(user, await sessions.start(user.id, userAgent));
    },

    /** Rotates the refresh token. Throws REFRESH_CONFLICT when another tab just rotated it. */
    async refresh(refreshToken: string, userAgent?: string): Promise<SignedIn> {
      const issued = await sessions.rotate(refreshToken, userAgent);
      return signedIn(await existingUser(issued.ownerId), issued);
    },

    async logout(refreshToken: string): Promise<void> {
      await sessions.endByToken(refreshToken);
    },

    /** Emails a reset link if the account exists (callers must not reveal whether it does). */
    async requestPasswordReset(email: string): Promise<void> {
      const user = await db.user.findUnique({ where: { email } });
      if (!user) return;
      const token = await createEmailToken(db, user.id, 'reset_password');
      await sendEmail(passwordResetEmail(settings.appUrl, user.email, user.name, token));
    },

    /** Sets a new password and ends every session of the user. */
    async resetPassword(token: string, password: string): Promise<void> {
      const passwordHash = await hashPassword(password);
      const userId = await db.$transaction(async (tx) => {
        const id = await consumeEmailToken(tx, 'reset_password', token);
        if (!id) return null;
        // Receiving the reset email also proves the address.
        const user = await tx.user.findUniqueOrThrow({ where: { id } });
        await tx.user.update({
          where: { id },
          data: { passwordHash, emailVerifiedAt: user.emailVerifiedAt ?? new Date() },
        });
        return id;
      });
      if (!userId)
        throw new ValidationError(undefined, 'This reset link is invalid or has expired');
      await sessions.endAllForUser(userId);
    },

    async verifyEmail(token: string): Promise<void> {
      const verified = await db.$transaction(async (tx) => {
        const id = await consumeEmailToken(tx, 'verify_email', token);
        if (!id) return false;
        await tx.user.update({ where: { id }, data: { emailVerifiedAt: new Date() } });
        return true;
      });
      if (!verified) {
        throw new ValidationError(undefined, 'This verification link is invalid or has expired');
      }
    },

    async profile(userId: string): Promise<UserProfile> {
      return toProfile(await existingUser(userId));
    },

    /** Sends a new verification link, unless the email is already verified. */
    async resendVerification(userId: string): Promise<void> {
      const user = await existingUser(userId);
      if (user.emailVerifiedAt) return;
      const token = await createEmailToken(db, user.id, 'verify_email');
      await sendEmail(verificationEmail(settings.appUrl, user.email, user.name, token));
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
