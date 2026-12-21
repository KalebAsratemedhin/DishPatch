import {
  AppError,
  readCookie,
  requireCustomer,
  UnauthorizedError,
  validateBody,
} from '@dishpatch/common';
import {
  CUSTOMER_REFRESH_COOKIE,
  customerRegisterBody,
  loginBody,
  updateCustomerBody,
  type CustomerAuthResponse,
} from '@dishpatch/contracts';
import { Router, type CookieOptions, type Request, type Response } from 'express';
import type { CustomerSignedIn, CustomersService } from './customers.service.js';

/** Customer auth over HTTP: the refresh token travels in its own httpOnly cookie. */
export function customerRoutes(
  customers: CustomersService,
  { cookieSecure }: { cookieSecure: boolean },
) {
  const router = Router();
  const cookie: CookieOptions = {
    httpOnly: true,
    secure: cookieSecure,
    sameSite: 'lax',
    path: CUSTOMER_REFRESH_COOKIE.path,
  };
  const refreshCookie = (req: Request) =>
    readCookie(req.headers.cookie, CUSTOMER_REFRESH_COOKIE.name);

  function respond(res: Response, signedIn: CustomerSignedIn, status = 200) {
    res.cookie(CUSTOMER_REFRESH_COOKIE.name, signedIn.refresh.refreshToken, {
      ...cookie,
      expires: signedIn.refresh.expiresAt,
    });
    const body: CustomerAuthResponse = {
      accessToken: signedIn.accessToken,
      customer: signedIn.customer,
    };
    res.status(status).json(body);
  }

  router.post('/customer/auth/register', validateBody(customerRegisterBody), async (req, res) => {
    respond(res, await customers.register(req.body, req.get('user-agent')), 201);
  });

  router.post('/customer/auth/login', validateBody(loginBody), async (req, res) => {
    respond(res, await customers.login(req.body, req.get('user-agent')));
  });

  router.post('/customer/auth/refresh', async (req, res) => {
    const token = refreshCookie(req);
    if (!token) throw new UnauthorizedError('Not signed in');
    try {
      respond(res, await customers.refresh(token, req.get('user-agent')));
    } catch (err) {
      // On a conflict, a concurrent refresh already replaced the cookie: keep it.
      if (!(err instanceof AppError && err.code === 'REFRESH_CONFLICT')) {
        res.clearCookie(CUSTOMER_REFRESH_COOKIE.name, cookie);
      }
      throw err;
    }
  });

  router.post('/customer/auth/logout', async (req, res) => {
    const token = refreshCookie(req);
    if (token) await customers.logout(token);
    res.clearCookie(CUSTOMER_REFRESH_COOKIE.name, cookie);
    res.status(204).end();
  });

  router.get('/customer/me', async (req, res) => {
    res.json(await customers.profile(requireCustomer(req).customerId));
  });

  router.patch('/customer/me', validateBody(updateCustomerBody), async (req, res) => {
    res.json(await customers.update(requireCustomer(req).customerId, req.body));
  });

  return router;
}
