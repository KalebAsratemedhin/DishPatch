'use client';

import { PLANS, type BillingOverview } from '@dishpatch/contracts';
import { Button } from '@dishpatch/ui/components/button';
import { FullPageMessage, FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { formatMoney } from '@dishpatch/ui/lib/money';
import { CreditCard } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { RoleGate } from '@/components/auth/guards';
import { FormSection } from '@/components/forms/form-section';
import { PageHeader } from '@/components/page-header';
import { useActiveOrganization } from '@/hooks/use-organization';
import { billingDay, billingMonth, cardName } from '@/lib/billing';
import {
  useAddCardMutation,
  useBillingQuery,
  useConfirmCheckoutMutation,
  useRemoveCardMutation,
} from '@/store/api/billing-api';
import { InvoiceLines } from './invoice-lines';
import { Invoices } from './invoices';
import { PlanPicker } from './plan-picker';

/** The plan, what this month adds up to, the card on file and past invoices. */
export function BillingPage() {
  const { active } = useActiveOrganization();
  const org = active!;
  const owner = org.role === 'org_owner';
  const billing = useBillingQuery(org.id, { skip: !owner });
  const returning = useCheckoutReturn(owner);
  return (
    <RoleGate allow={['org_owner']}>
      <PageHeader
        title="Billing"
        description="Your plan, this month’s deliveries and your invoices."
      />
      {billing.data && !returning ? (
        <div className="grid max-w-5xl gap-10">
          <CurrentMonth billing={billing.data} />
          <PlanPicker billing={billing.data} />
          <PaymentMethod billing={billing.data} />
          <Invoices organizationId={org.id} paymentsEnabled={billing.data.paymentsEnabled} />
        </div>
      ) : billing.isError ? (
        <FullPageMessage
          title="We couldn’t load your billing"
          description={errorMessage(billing.error)}
          action={<Button onClick={() => billing.refetch()}>Try again</Button>}
        />
      ) : (
        <FullPageSpinner label={returning ? 'Checking with Stripe' : undefined} />
      )}
    </RoleGate>
  );
}

/** Coming back from Stripe (`?checkout=…`): applies the result once. True while that runs. */
function useCheckoutReturn(owner: boolean): boolean {
  const sessionId = useSearchParams().get('checkout');
  const router = useRouter();
  const [confirm] = useConfirmCheckoutMutation();
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (!sessionId || !owner || handled.current === sessionId) return;
    handled.current = sessionId;
    confirm(sessionId)
      .unwrap()
      .then(() => toast.success('All set. Your payment details are up to date.'))
      .catch((e: unknown) => toast.error(errorMessage(e)))
      .finally(() => router.replace('/dashboard/billing'));
  }, [sessionId, owner, confirm, router]);
  return Boolean(sessionId);
}

function CurrentMonth({ billing }: { billing: BillingOverview }) {
  const { deliveries, includedDeliveries, estimate, currency } = billing;
  const used = Math.min(deliveries, includedDeliveries);
  return (
    <FormSection
      title={billingMonth(billing.periodStart)}
      description={`What the month adds up to so far. Your invoice comes after it ends on ${billingDay(new Date(Date.parse(billing.periodEnd) - 1).toISOString())}.`}
    >
      <div className="grid gap-6 sm:grid-cols-2">
        <div>
          <p className="text-sm text-muted-foreground">Next invoice, so far</p>
          <p className="mt-1 text-3xl font-semibold tabular-nums">
            {formatMoney(estimate.totalMinor, currency)}
          </p>
        </div>
        <div>
          <p className="text-sm text-muted-foreground">Deliveries</p>
          <p className="mt-1 text-3xl font-semibold tabular-nums">{deliveries}</p>
          {includedDeliveries > 0 && (
            <>
              <div
                className="mt-2 h-2 overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-label="Included deliveries used"
                aria-valuenow={used}
                aria-valuemin={0}
                aria-valuemax={includedDeliveries}
              >
                <div
                  className="h-full rounded-full bg-primary"
                  style={{ width: `${(used / includedDeliveries) * 100}%` }}
                />
              </div>
              <p className="mt-1.5 text-sm text-muted-foreground">
                {used} of {includedDeliveries} included deliveries used
              </p>
            </>
          )}
        </div>
      </div>
      {estimate.lines.length > 0 && <InvoiceLines lines={estimate.lines} currency={currency} />}
    </FormSection>
  );
}

function PaymentMethod({ billing }: { billing: BillingOverview }) {
  const [addCard, adding] = useAddCardMutation();
  const [removeCard, removing] = useRemoveCardMutation();
  const [leaving, setLeaving] = useState(false);
  const { card, paymentsEnabled } = billing;

  if (!paymentsEnabled) {
    return (
      <FormSection title="Payment method" description="The card your invoices are charged to.">
        <p className="text-sm text-muted-foreground">
          Card payments aren’t set up yet, so invoices are issued but not charged.
        </p>
      </FormSection>
    );
  }

  const openStripe = () =>
    addCard()
      .unwrap()
      .then(({ url }) => {
        setLeaving(true);
        window.location.assign(url);
      })
      .catch((e: unknown) => toast.error(errorMessage(e)));

  const remove = () =>
    removeCard()
      .unwrap()
      .then(() => toast.success('Card removed'))
      .catch((e: unknown) => toast.error(errorMessage(e)));

  // Without a card, the plan's fee couldn't be collected.
  const needsCard =
    PLANS[billing.plan].priceMinor > 0 ||
    billing.overdueMinor > 0 ||
    billing.estimate.totalMinor > 0;

  return (
    <FormSection
      title="Payment method"
      description="The card your invoices are charged to. Stripe keeps the details; we never see them."
      footer={
        <>
          {card && !needsCard && (
            <Button variant="ghost" onClick={remove} disabled={removing.isLoading}>
              Remove
            </Button>
          )}
          <Button
            variant={card ? 'outline' : 'default'}
            onClick={openStripe}
            disabled={adding.isLoading || leaving}
          >
            {adding.isLoading || leaving ? 'Opening Stripe…' : card ? 'Replace card' : 'Add a card'}
          </Button>
        </>
      }
    >
      <div className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted">
          <CreditCard className="size-5" aria-hidden />
        </span>
        {card ? (
          <div>
            <p className="font-medium">{cardName(card)}</p>
            <p className="text-sm text-muted-foreground">
              Expires {String(card.expMonth).padStart(2, '0')}/{card.expYear}
            </p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            No card yet. Add one so your invoices are paid automatically.
          </p>
        )}
      </div>
    </FormSection>
  );
}
