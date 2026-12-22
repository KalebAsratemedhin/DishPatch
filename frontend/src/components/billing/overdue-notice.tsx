'use client';

import { Alert, AlertAction, AlertDescription, AlertTitle } from '@dishpatch/ui/components/alert';
import { buttonVariants } from '@dishpatch/ui/components/button';
import { formatMoney } from '@dishpatch/ui/lib/money';
import Link from 'next/link';
import { useBillingQuery } from '@/store/api/billing-api';

/** Tells owners on every page that a payment failed. */
export function OverdueNotice({ organizationId }: { organizationId: string }) {
  const { data } = useBillingQuery(organizationId);
  if (!data || data.status === 'active') return null;
  const amount = formatMoney(data.overdueMinor, data.currency);
  return (
    <Alert className="mb-6" variant="destructive">
      <AlertTitle>
        {data.status === 'unpaid' ? 'Your plan is paused' : 'Your payment didn’t go through'}
      </AlertTitle>
      <AlertDescription>
        {data.status === 'unpaid'
          ? `Pay the ${amount} that’s open to get your plan’s extras back. Orders and deliveries keep working.`
          : `We couldn’t collect ${amount}. Check your card before we try again.`}
      </AlertDescription>
      <AlertAction>
        <Link
          href="/dashboard/billing"
          className={buttonVariants({ size: 'sm', variant: 'outline' })}
        >
          Go to Billing
        </Link>
      </AlertAction>
    </Alert>
  );
}
