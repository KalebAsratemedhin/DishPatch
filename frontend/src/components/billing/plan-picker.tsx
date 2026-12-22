'use client';

import {
  DISTANCE_SURCHARGE,
  isUpgrade,
  PLAN_IDS,
  PLANS,
  type BillingOverview,
  type Plan,
  type PlanId,
} from '@dishpatch/contracts';
import { Badge } from '@dishpatch/ui/components/badge';
import { Button } from '@dishpatch/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@dishpatch/ui/components/dialog';
import { FormError } from '@dishpatch/ui/components/field';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { formatMoney } from '@dishpatch/ui/lib/money';
import { cn } from '@dishpatch/ui/lib/utils';
import { Check } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { billingDay } from '@/lib/billing';
import { useChangePlanMutation } from '@/store/api/billing-api';

const featuresOf = (plan: Plan, currency: string) => [
  plan.includedDeliveries > 0
    ? `${plan.includedDeliveries} deliveries included, then ${formatMoney(plan.deliveryFeeMinor, currency)} each`
    : `${formatMoney(plan.deliveryFeeMinor, currency)} per delivery`,
  plan.branchLimit === null ? 'Unlimited branches' : `Up to ${plan.branchLimit} branches`,
  plan.menuItemLimit === null ? 'Unlimited menu items' : `Up to ${plan.menuItemLimit} menu items`,
  plan.analytics === 'advanced' ? 'Advanced reports' : 'Basic reports',
  `${plan.apiRequestsPerMinute.toLocaleString()} API requests a minute`,
];

/** The plans side by side. Moving up applies now, moving down when the month ends. */
export function PlanPicker({ billing }: { billing: BillingOverview }) {
  const [choosing, setChoosing] = useState<PlanId | null>(null);
  const [change, changing] = useChangePlanMutation();
  const { plan: current, pendingPlan, currency } = billing;

  const keep = () =>
    change(current)
      .unwrap()
      .then(() => toast.success(`You’re staying on ${PLANS[current].name}`))
      .catch((e: unknown) => toast.error(errorMessage(e)));

  return (
    <section>
      <h2 className="text-lg font-semibold">Plan</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Deliveries beyond {DISTANCE_SURCHARGE.freeKm} km cost{' '}
        {formatMoney(DISTANCE_SURCHARGE.perKmMinor, currency)} more per extra kilometre, and some
        zones have a surcharge.
      </p>
      <ul className="mt-4 grid gap-4 lg:grid-cols-3">
        {PLAN_IDS.map((id) => {
          const plan = PLANS[id];
          return (
            <li
              key={id}
              className={cn(
                'flex flex-col gap-4 rounded-2xl border bg-card p-6',
                id === current && 'border-primary',
              )}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-lg font-semibold">{plan.name}</h3>
                  {id === current && <Badge variant="primary">Your plan</Badge>}
                  {id === pendingPlan && (
                    <Badge variant="warning">From {billingDay(billing.periodEnd)}</Badge>
                  )}
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{plan.summary}</p>
              </div>
              <p>
                <span className="text-2xl font-semibold tabular-nums">
                  {formatMoney(plan.priceMinor, currency)}
                </span>{' '}
                <span className="text-sm text-muted-foreground">a month</span>
              </p>
              <ul className="grid flex-1 content-start gap-2 text-sm">
                {featuresOf(plan, currency).map((feature) => (
                  <li key={feature} className="flex gap-2">
                    <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                    {feature}
                  </li>
                ))}
              </ul>
              {id === current ? (
                pendingPlan && (
                  <Button variant="outline" onClick={keep} disabled={changing.isLoading}>
                    Stay on {plan.name}
                  </Button>
                )
              ) : (
                <Button
                  variant={isUpgrade(current, id) ? 'default' : 'outline'}
                  disabled={id === pendingPlan}
                  onClick={() => setChoosing(id)}
                >
                  {id === pendingPlan
                    ? 'Scheduled'
                    : `${isUpgrade(current, id) ? 'Upgrade' : 'Switch'} to ${plan.name}`}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {choosing && (
        <ChangeDialog billing={billing} to={choosing} onClose={() => setChoosing(null)} />
      )}
    </section>
  );
}

function ChangeDialog({
  billing,
  to,
  onClose,
}: {
  billing: BillingOverview;
  to: PlanId;
  onClose: () => void;
}) {
  const [change, { isLoading, error }] = useChangePlanMutation();
  const plan = PLANS[to];
  const upgrade = isUpgrade(billing.plan, to);
  const price = formatMoney(plan.priceMinor, billing.currency);

  const confirm = () =>
    change(to)
      .unwrap()
      .then(() => {
        toast.success(
          upgrade
            ? `You’re on ${plan.name} now`
            : `You’ll move to ${plan.name} on ${billingDay(billing.periodEnd)}`,
        );
        onClose();
      })
      .catch(() => undefined);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {upgrade ? 'Upgrade' : 'Switch'} to {plan.name}?
          </DialogTitle>
          <DialogDescription>
            {upgrade
              ? `It starts right away at ${price} a month. This month you pay for the days that are left, on your next invoice.`
              : `You keep ${PLANS[billing.plan].name} until ${billingDay(billing.periodEnd)}. From then on it’s ${price} a month.`}
          </DialogDescription>
        </DialogHeader>
        <FormError message={error ? errorMessage(error) : null} />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={confirm} disabled={isLoading}>
            {upgrade ? `Upgrade to ${plan.name}` : `Switch to ${plan.name}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
