'use client';

import { DELIVERY_FEE, type PayoutAccount } from '@dishpatch/contracts';
import { Badge } from '@dishpatch/ui/components/badge';
import { Button, buttonVariants } from '@dishpatch/ui/components/button';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { ExternalLink, Landmark } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { FormSection } from '@/components/forms/form-section';
import { useConnectAccountMutation, usePayoutAccountQuery } from '@/store/api/billing-api';

const TEXT: Record<PayoutAccount['status'], string> = {
  off: 'Online payments aren’t set up on this server yet.',
  none: 'Connect your Stripe account so customers can pay by card when they order. Until then they pay you directly.',
  incomplete: 'You can’t take payments yet. Stripe is waiting for you to finish.',
  review: 'Stripe is checking your details. This page updates by itself.',
  ready: 'Customers pay by card when they order, and the money goes to your Stripe account.',
};

/** Stripe's names for what it asks for, in plain words. */
const NEEDS: [RegExp, string][] = [
  [/id_number|ssn_last_4/, 'Your ID number'],
  [/external_account/, 'A bank account for payouts'],
  [/verification/, 'A document that proves your identity or business'],
  [/tos_acceptance/, 'Accept Stripe’s terms'],
  [/\.dob\b/, 'Date of birth'],
  [/address/, 'Address'],
  [/phone/, 'Phone number'],
  [/email/, 'Email address'],
  [/tax_id/, 'Business tax number'],
  [/business_profile|business_type/, 'Details about your business'],
  [/first_name|last_name|company\.name/, 'Name'],
  [
    /owners|directors|executives|representative|person_/,
    'Details of the people behind the business',
  ],
];
const needLabels = (needs: string[]) => [
  ...new Set(needs.map((n) => NEEDS.find(([pattern]) => pattern.test(n))?.[1] ?? n)),
];

/** The restaurant's own Stripe account, where its customers' payments go. */
export function PayoutAccountSection({ organizationId }: { organizationId: string }) {
  const [waiting, setWaiting] = useState(false);
  const account = usePayoutAccountQuery(organizationId, {
    refetchOnMountOrArgChange: true,
    refetchOnFocus: true,
    pollingInterval: waiting ? 10_000 : 0,
  });
  const status = account.data?.status;
  if (waiting !== (status === 'review')) setWaiting(status === 'review');
  const [connect, connecting] = useConnectAccountMutation();
  const [leaving, setLeaving] = useState(false);
  const busy = connecting.isLoading || leaving;

  const openStripe = () =>
    connect()
      .unwrap()
      .then(({ url }) => {
        setLeaving(true);
        window.location.assign(url);
      })
      .catch((e: unknown) => toast.error(errorMessage(e)));

  return (
    <FormSection
      title="Customer payments"
      description={`You get the price of the food, less Stripe’s card fee. The customer also pays for delivery (${(DELIVERY_FEE.baseMinor / 100).toFixed(2)} plus ${(DELIVERY_FEE.perKmMinor / 100).toFixed(2)} per km), which goes to Dishpatch.`}
      footer={
        <>
          {account.data?.dashboardUrl && (
            <a
              href={account.data.dashboardUrl}
              target="_blank"
              rel="noreferrer"
              className={buttonVariants({ variant: 'outline' })}
            >
              Stripe dashboard <ExternalLink />
            </a>
          )}
          {(status === 'none' || status === 'incomplete') && (
            <Button onClick={openStripe} disabled={busy}>
              {busy ? 'Opening Stripe…' : status === 'none' ? 'Connect Stripe' : 'Finish on Stripe'}
            </Button>
          )}
        </>
      }
    >
      <div className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted">
          <Landmark className="size-5" aria-hidden />
        </span>
        <div className="grid gap-1">
          {status === 'ready' && <Badge variant="success">Connected</Badge>}
          <p className="text-sm text-muted-foreground">
            {status ? TEXT[status] : account.isError ? errorMessage(account.error) : 'Checking…'}
          </p>
        </div>
        {account.isError && (
          <Button variant="outline" size="sm" onClick={() => account.refetch()}>
            Try again
          </Button>
        )}
      </div>
      {account.data?.accountId && (
        <dl className="grid gap-3 text-sm">
          {account.data.needs.length > 0 && (
            <div>
              <dt className="font-medium">Stripe needs</dt>
              <dd>
                <ul className="mt-1 list-disc pl-5 text-muted-foreground">
                  {needLabels(account.data.needs).map((need) => (
                    <li key={need}>{need}</li>
                  ))}
                </ul>
              </dd>
            </div>
          )}
          {account.data.problems.length > 0 && (
            <div>
              <dt className="font-medium">Stripe couldn’t accept</dt>
              <dd className="mt-1 text-destructive">{account.data.problems.join(' ')}</dd>
            </div>
          )}
          <div className="flex justify-between gap-4">
            <dt>Card payments</dt>
            <dd className="text-muted-foreground">{status === 'ready' ? 'On' : 'Off'}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt>Payouts to your bank</dt>
            <dd className="text-muted-foreground">{account.data.payoutsReady ? 'On' : 'Off'}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt>Stripe account</dt>
            <dd className="font-mono text-xs text-muted-foreground">{account.data.accountId}</dd>
          </div>
        </dl>
      )}
    </FormSection>
  );
}
