import {
  ConflictError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '@dishpatch/common';
import {
  CUSTOMER_TOKEN_AUDIENCE,
  ACCESS_TOKEN_ISSUER,
  MAX_CUSTOMER_ADDRESSES,
  createEvent,
  customerDeleted,
  type CustomerAddress,
  type CustomerProfile,
  type CustomerTokenClaims,
  type changeCustomerEmailBody,
  type changeCustomerPasswordBody,
  type customerAddressBody,
  type customerRegisterBody,
  type loginBody,
  type updateCustomerBody,
} from '@dishpatch/contracts';
import { SignJWT } from 'jose';
import type { z } from 'zod';
import type { Customer, CustomerAddress as AddressRow } from '../../generated/prisma/client.js';
import type { Db } from '../../infra/db.js';
import { addToOutbox, type EventPublisher } from '../../infra/events.js';
import { SERVICE } from '../../service.js';
import { burnPasswordCheck, hashPassword, verifyPassword } from '../auth/passwords.js';
import type { IssuedRefreshToken, Sessions } from '../auth/sessions.js';
import type { AuthSettings } from '../auth/settings.js';

export interface CustomersDeps {
  db: Db;
  /** Sessions over the customers' own refresh tokens. */
  sessions: Sessions;
  settings: AuthSettings;
  events: EventPublisher;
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

const toAddress = (row: AddressRow): CustomerAddress => ({
  id: row.id,
  label: row.label,
  line1: row.line1,
  line2: row.line2,
  city: row.city,
  postalCode: row.postalCode,
  country: row.country,
  instructions: row.instructions,
  location: row.lat !== null && row.lng !== null ? { lat: row.lat, lng: row.lng } : null,
  isDefault: row.isDefault,
});

const addressData = (input: z.output<typeof customerAddressBody>) => ({
  label: input.label,
  line1: input.line1,
  line2: input.line2,
  city: input.city,
  postalCode: input.postalCode,
  country: input.country,
  instructions: input.instructions,
  lat: input.location?.lat ?? null,
  lng: input.location?.lng ?? null,
});

const isUniqueViolation = (err: unknown) => (err as { code?: string }).code === 'P2002';

/** Storefront accounts: sign-up, sign-in, sessions and the profile used to pre-fill checkout. */
export function createCustomersService({ db, sessions, settings, events }: CustomersDeps) {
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

  /** Checks the password of a signed-in customer before a sensitive change. */
  async function confirmed(customerId: string, password: string) {
    const customer = await existing(customerId);
    if (!(await verifyPassword(customer.passwordHash, password))) {
      throw new ValidationError(undefined, 'That isn’t your current password');
    }
    return customer;
  }

  async function ownAddress(customerId: string, addressId: string) {
    const row = await db.customerAddress.findFirst({ where: { id: addressId, customerId } });
    if (!row) throw new NotFoundError('Address not found');
    return row;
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

    async changeEmail(
      customerId: string,
      input: z.output<typeof changeCustomerEmailBody>,
    ): Promise<CustomerProfile> {
      await confirmed(customerId, input.password);
      try {
        return toProfile(
          await db.customer.update({ where: { id: customerId }, data: { email: input.email } }),
        );
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new ConflictError('EMAIL_TAKEN', 'An account with this email already exists');
        }
        throw err;
      }
    },

    /** Changes the password and signs out every other session. */
    async changePassword(
      customerId: string,
      currentSessionId: string,
      input: z.output<typeof changeCustomerPasswordBody>,
    ): Promise<void> {
      const customer = await existing(customerId);
      if (!(await verifyPassword(customer.passwordHash, input.currentPassword))) {
        throw new ValidationError(undefined, 'That isn’t your current password');
      }
      await db.customer.update({
        where: { id: customerId },
        data: { passwordHash: await hashPassword(input.newPassword) },
      });
      await sessions.endAllForUser(customerId, { except: currentSessionId });
    },

    /** Signs out every session but this one. */
    signOutOthers: (customerId: string, currentSessionId: string) =>
      sessions.endAllForUser(customerId, { except: currentSessionId }),

    /**
     * Closes the account: the customer, their addresses and sessions are deleted, and other
     * services are told (orders and reviews stay with the restaurant, anonymised).
     */
    async delete(customerId: string, password: string): Promise<void> {
      await confirmed(customerId, password);
      await sessions.endAllForUser(customerId);
      await db.$transaction(async (tx) => {
        await tx.customer.delete({ where: { id: customerId } });
        await addToOutbox(tx, [
          createEvent(customerDeleted, { customerId }, { producer: SERVICE }),
        ]);
      });
      events.notify();
    },

    async addresses(customerId: string): Promise<CustomerAddress[]> {
      const rows = await db.customerAddress.findMany({
        where: { customerId },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      });
      return rows.map(toAddress);
    },

    async addAddress(
      customerId: string,
      input: z.output<typeof customerAddressBody>,
    ): Promise<CustomerAddress> {
      await existing(customerId);
      const row = await db.$transaction(async (tx) => {
        const count = await tx.customerAddress.count({ where: { customerId } });
        if (count >= MAX_CUSTOMER_ADDRESSES) {
          throw new ConflictError(
            'TOO_MANY_ADDRESSES',
            `You can save up to ${MAX_CUSTOMER_ADDRESSES} addresses`,
          );
        }
        // The first address is the default.
        const isDefault = count === 0 || input.isDefault === true;
        if (isDefault) {
          await tx.customerAddress.updateMany({
            where: { customerId },
            data: { isDefault: false },
          });
        }
        return tx.customerAddress.create({
          data: { customerId, ...addressData(input), isDefault },
        });
      });
      return toAddress(row);
    },

    async updateAddress(
      customerId: string,
      addressId: string,
      input: z.output<typeof customerAddressBody>,
    ): Promise<CustomerAddress> {
      const current = await ownAddress(customerId, addressId);
      const row = await db.$transaction(async (tx) => {
        // The default stays until another address becomes the default.
        const isDefault = current.isDefault || input.isDefault === true;
        if (isDefault && !current.isDefault) {
          await tx.customerAddress.updateMany({
            where: { customerId },
            data: { isDefault: false },
          });
        }
        return tx.customerAddress.update({
          where: { id: addressId },
          data: { ...addressData(input), isDefault },
        });
      });
      return toAddress(row);
    },

    async removeAddress(customerId: string, addressId: string): Promise<void> {
      const current = await ownAddress(customerId, addressId);
      await db.$transaction(async (tx) => {
        await tx.customerAddress.delete({ where: { id: addressId } });
        if (current.isDefault) {
          const next = await tx.customerAddress.findFirst({
            where: { customerId },
            orderBy: { createdAt: 'asc' },
          });
          if (next) {
            await tx.customerAddress.update({ where: { id: next.id }, data: { isDefault: true } });
          }
        }
      });
    },
  };
}

export type CustomersService = ReturnType<typeof createCustomersService>;
