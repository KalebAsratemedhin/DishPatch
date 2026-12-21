import {
  AppError,
  NotFoundError,
  readCookie,
  requireCustomer,
  UnauthorizedError,
  validateBody,
} from '@dishpatch/common';
import {
  CUSTOMER_REFRESH_COOKIE,
  changeCustomerEmailBody,
  changeCustomerPasswordBody,
  customerAddressBody,
  customerRegisterBody,
  deleteCustomerBody,
  loginBody,
  updateCustomerBody,
  type CustomerAuthResponse,
} from '@dishpatch/contracts';
import { Router, type CookieOptions, type Request, type Response } from 'express';
import type { CustomerSignedIn, CustomersService } from './customers.service.js';

/** Customer auth over HTTP: the refresh token travels in its own httpOnly cookie. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function uuidParam(value: unknown): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new NotFoundError('Address not found');
  return value;
}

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

  router.put('/customer/me/email', validateBody(changeCustomerEmailBody), async (req, res) => {
    res.json(await customers.changeEmail(requireCustomer(req).customerId, req.body));
  });

  router.put(
    '/customer/me/password',
    validateBody(changeCustomerPasswordBody),
    async (req, res) => {
      const actor = requireCustomer(req);
      await customers.changePassword(actor.customerId, actor.sessionId, req.body);
      res.status(204).end();
    },
  );

  router.post('/customer/me/sessions/end-others', async (req, res) => {
    const actor = requireCustomer(req);
    await customers.signOutOthers(actor.customerId, actor.sessionId);
    res.status(204).end();
  });

  router.post('/customer/me/delete', validateBody(deleteCustomerBody), async (req, res) => {
    await customers.delete(requireCustomer(req).customerId, req.body.password);
    res.clearCookie(CUSTOMER_REFRESH_COOKIE.name, cookie);
    res.status(204).end();
  });

  router.get('/customer/me/addresses', async (req, res) => {
    res.json(await customers.addresses(requireCustomer(req).customerId));
  });

  router.post('/customer/me/addresses', validateBody(customerAddressBody), async (req, res) => {
    res.status(201).json(await customers.addAddress(requireCustomer(req).customerId, req.body));
  });

  router.put(
    '/customer/me/addresses/:addressId',
    validateBody(customerAddressBody),
    async (req, res) => {
      const { customerId } = requireCustomer(req);
      res.json(
        await customers.updateAddress(customerId, uuidParam(req.params.addressId), req.body),
      );
    },
  );

  router.delete('/customer/me/addresses/:addressId', async (req, res) => {
    const { customerId } = requireCustomer(req);
    await customers.removeAddress(customerId, uuidParam(req.params.addressId));
    res.status(204).end();
  });

  return router;
}
