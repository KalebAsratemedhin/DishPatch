import { AppError } from '@dishpatch/common';
import type { CheckoutLink, PayoutAccount } from '@dishpatch/contracts';
import { ConnectRefusedError } from '../../infra/payments.js';
import type { BillingDeps } from './deps.js';
import { lockSubscription } from './subscriptions.js';

/** Restaurants' own Stripe accounts, where their customers' online payments go. */
export function createAccounts({
  db,
  payments,
  organizations,
  logger,
  appUrl,
  now,
}: BillingDeps & { now: () => Date }) {
  const returnUrl = `${appUrl.replace(/\/$/, '')}/dashboard/billing`;

  async function viaStripe<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (err) {
      logger.error({ err }, 'Stripe account call failed');
      if (err instanceof ConnectRefusedError) {
        throw new AppError(
          503,
          'CONNECT_OFF',
          'Dishpatch’s Stripe account can’t connect restaurants yet: Stripe Connect has to be set up on it first.',
        );
      }
      throw new AppError(502, 'PAYMENTS_UNAVAILABLE', 'We couldn’t reach Stripe. Try again.');
    }
  }

  return {
    /** The account to pay an organization on; null until it can take payments. */
    async accountOf(organizationId: string): Promise<string | null> {
      if (!payments.enabled) return null;
      const s = await db.subscription.findUnique({ where: { organizationId } });
      if (!s?.stripeAccountId) return null;
      if (s.accountReady) return s.stripeAccountId;
      // Stripe may have finished checking since the owner last looked. (Callers cache the answer.)
      const account = await payments.account(s.stripeAccountId).catch((err: unknown) => {
        logger.warn({ err, organizationId }, 'Could not check a Stripe account');
        return null;
      });
      if (!account?.ready) return null;
      await db.subscription.updateMany({
        where: { organizationId, stripeAccountId: s.stripeAccountId },
        data: { accountReady: true },
      });
      return s.stripeAccountId;
    },

    /** How far the account is, asked from Stripe. */
    async status(organizationId: string): Promise<PayoutAccount> {
      const nothing = {
        accountId: null,
        needs: [],
        problems: [],
        payoutsReady: false,
        dashboardUrl: null,
      };
      if (!payments.enabled) return { status: 'off', ...nothing };
      const s = await db.subscription.findUnique({ where: { organizationId } });
      const accountId = s?.stripeAccountId;
      if (!accountId) return { status: 'none', ...nothing };
      const account = await viaStripe(() => payments.account(accountId));
      if (Boolean(account?.ready) !== s.accountReady || !account) {
        await db.subscription.updateMany({
          where: { organizationId, stripeAccountId: accountId },
          data: account
            ? { accountReady: account.ready }
            : { stripeAccountId: null, accountReady: false },
        });
      }
      if (!account) return { status: 'none', ...nothing };
      const { ready, submitted, needs, problems, payoutsReady } = account;
      return {
        // Stripe only checks once it has everything it asked for.
        status: ready ? 'ready' : submitted && needs.length === 0 ? 'review' : 'incomplete',
        accountId,
        needs,
        problems,
        payoutsReady,
        dashboardUrl: payments.dashboardUrl,
      };
    },

    /** Stripe's page to connect an account, or to finish doing so. */
    async connectPage(organizationId: string): Promise<CheckoutLink> {
      if (!payments.enabled) {
        throw new AppError(503, 'PAYMENTS_OFF', 'Card payments aren’t set up on this server yet');
      }
      const contact = await organizations.contact(organizationId);
      return viaStripe(async () => {
        const s = await db.$transaction((tx) => lockSubscription(tx, organizationId, now()));
        let accountId = s.stripeAccountId;
        if (!accountId) {
          const created = await payments.createAccount({
            organizationId,
            name: contact?.name ?? 'Restaurant',
            email: contact?.ownerEmails[0],
          });
          // Two clicks at once: the first one's account is used.
          await db.subscription.updateMany({
            where: { organizationId, stripeAccountId: null },
            data: { stripeAccountId: created, accountReady: false },
          });
          const saved = await db.subscription.findUniqueOrThrow({ where: { organizationId } });
          accountId = saved.stripeAccountId!;
        }
        return { url: await payments.accountPage({ accountId, returnUrl }) };
      });
    },
  };
}
