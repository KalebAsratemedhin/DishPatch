import {
  AppError,
  readCookie,
  requireUser,
  UnauthorizedError,
  validateBody,
} from '@dishpatch/common';
import {
  forgotPasswordBody,
  loginBody,
  REFRESH_COOKIE,
  registerBody,
  resetPasswordBody,
  verifyEmailBody,
  type AuthResponse,
} from '@dishpatch/contracts';
import { Router, type CookieOptions, type Request, type Response } from 'express';
import type { AuthService, SignedIn } from './auth.service.js';

/** HTTP for the auth service: the refresh token travels in an httpOnly cookie. */
export function authRoutes(auth: AuthService, { cookieSecure }: { cookieSecure: boolean }) {
  const router = Router();

  const cookie: CookieOptions = {
    httpOnly: true,
    secure: cookieSecure,
    sameSite: 'lax',
    path: REFRESH_COOKIE.path,
  };

  const refreshCookie = (req: Request) => readCookie(req.headers.cookie, REFRESH_COOKIE.name);

  function respond(res: Response, signedIn: SignedIn, status = 200) {
    const { refresh, accessToken, user } = signedIn;
    res.cookie(REFRESH_COOKIE.name, refresh.refreshToken, {
      ...cookie,
      expires: refresh.expiresAt,
    });
    const body: AuthResponse = { accessToken, user };
    res.status(status).json(body);
  }

  router.post('/auth/register', validateBody(registerBody), async (req, res) => {
    respond(res, await auth.register(req.body, req.get('user-agent')), 201);
  });

  router.post('/auth/login', validateBody(loginBody), async (req, res) => {
    respond(res, await auth.login(req.body, req.get('user-agent')));
  });

  router.post('/auth/refresh', async (req, res) => {
    const token = refreshCookie(req);
    if (!token) throw new UnauthorizedError('Not signed in');
    try {
      respond(res, await auth.refresh(token, req.get('user-agent')));
    } catch (err) {
      // On a conflict, a concurrent refresh already replaced the cookie: keep it.
      if (!(err instanceof AppError && err.code === 'REFRESH_CONFLICT')) {
        res.clearCookie(REFRESH_COOKIE.name, cookie);
      }
      throw err;
    }
  });

  router.post('/auth/logout', async (req, res) => {
    const token = refreshCookie(req);
    if (token) await auth.logout(token);
    res.clearCookie(REFRESH_COOKIE.name, cookie);
    res.status(204).end();
  });

  // Always 202, so the response doesn't reveal whether an account exists.
  router.post('/auth/password/forgot', validateBody(forgotPasswordBody), async (req, res) => {
    await auth.requestPasswordReset(req.body.email);
    res.status(202).json({ status: 'accepted' });
  });

  router.post('/auth/password/reset', validateBody(resetPasswordBody), async (req, res) => {
    await auth.resetPassword(req.body.token, req.body.password);
    res.status(204).end();
  });

  router.post('/auth/email/verify', validateBody(verifyEmailBody), async (req, res) => {
    await auth.verifyEmail(req.body.token);
    res.status(204).end();
  });

  router.get('/me', async (req, res) => {
    res.json(await auth.profile(requireUser(req).userId));
  });

  router.post('/me/email/resend-verification', async (req, res) => {
    await auth.resendVerification(requireUser(req).userId);
    res.status(202).json({ status: 'accepted' });
  });

  return router;
}
