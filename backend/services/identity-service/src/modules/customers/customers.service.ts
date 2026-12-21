import { ConflictError, UnauthorizedError } from '@dishpatch/common';
import {
  CUSTOMER_TOKEN_AUDIENCE,
  ACCESS_TOKEN_ISSUER,
  type CustomerProfile,
  type CustomerTokenClaims,
  type customerRegisterBody,
  type loginBody,
  type updateCustomerBody,
} from '@dishpatch/contracts';
import { SignJWT } from 'jose';
import type { z } from 'zod';
import type { Customer } from '../../generated/prisma/client.js';
import type { Db } from '../../infra/db.js';
import { burnPasswordCheck, hashPassword, verifyPassword } from '../auth/passwords.js';
import type { IssuedRefreshToken, Sessions } from '../auth/sessions.js';
import type { AuthSettings } from '../auth/settings.js';

export interface CustomersDeps {
  db: Db;
  /** Sessions over the customers' own refresh tokens. */
  sessions: Sessions;
  settings: AuthSettings;
}

export interface CustomerSignedIn {
  customer: CustomerProfile;
  accessToken: string;
  refresh: IssuedRefreshToken;
}

const toProfile = (customer: Customer): CustomerProfile => ({
  id: customer.id,
  email: customer.email,
  name: customer.name,
  phone: customer.phone,
});

const isUniqueViolation = (err: unknown) => (err as { code?: string }).code === 'P2002';

/** Storefront accounts: sign-up, sign-in, sessions and the profile used to pre-fill checkout. */
export function createCustomersService({ db, sessions, settings }: CustomersDeps) {
  async function signedIn(
    customer: Customer,
    refresh: IssuedRefreshToken,
  ): Promise<CustomerSignedIn> {
    const claims: Omit<CustomerTokenClaims, 'sub'> = {
      sid: refresh.sessionId,
      email: customer.email,
      name: customer.name,
    };
    const accessToken = await new SignJWT(claims)
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(customer.id)
      .setIssuer(ACCESS_TOKEN_ISSUER)
      .setAudience(CUSTOMER_TOKEN_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(`${settings.accessTokenTtlSeconds}s`)
      .sign(new TextEncoder().encode(settings.jwtSecret));
    return { customer: toProfile(customer), accessToken, refresh };
  }

  async function existing(customerId: string) {
    const customer = await db.customer.findUnique({ where: { id: customerId } });
    if (!customer) throw new UnauthorizedError('Account no longer exists');
    return customer;
  }

  return {
    async register(
      input: z.output<typeof customerRegisterBody>,
      userAgent?: string,
    ): Promise<CustomerSignedIn> {
      let customer: Customer;
      try {
        customer = await db.customer.create({
          data: {
            email: input.email,
            name: input.name,
            phone: input.phone,
            passwordHash: await hashPassword(input.password),
          },
        });
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new ConflictError('EMAIL_TAKEN', 'An account with this email already exists');
        }
        throw err;
      }
      return signedIn(customer, await sessions.start(customer.id, userAgent));
    },

    async login(input: z.output<typeof loginBody>, userAgent?: string): Promise<CustomerSignedIn> {
      const customer = await db.customer.findUnique({ where: { email: input.email } });
      if (!customer) {
        await burnPasswordCheck(input.password);
        throw new UnauthorizedError('Wrong email or password');
      }
      if (!(await verifyPassword(customer.passwordHash, input.password))) {
        throw new UnauthorizedError('Wrong email or password');
      }
      return signedIn(customer, await sessions.start(customer.id, userAgent));
    },

    async refresh(refreshToken: string, userAgent?: string): Promise<CustomerSignedIn> {
      const issued = await sessions.rotate(refreshToken, userAgent);
      return signedIn(await existing(issued.ownerId), issued);
    },

    logout: (refreshToken: string) => sessions.endByToken(refreshToken),

    async profile(customerId: string): Promise<CustomerProfile> {
      return toProfile(await existing(customerId));
    },

    async update(
      customerId: string,
      input: z.output<typeof updateCustomerBody>,
    ): Promise<CustomerProfile> {
      await existing(customerId);
      return toProfile(
        await db.customer.update({
          where: { id: customerId },
          data: { name: input.name, phone: input.phone },
        }),
      );
    },
  };
}

export type CustomersService = ReturnType<typeof createCustomersService>;
