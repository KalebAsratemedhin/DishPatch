import { PLANS, type InvoiceLine, type PlanId } from '@dishpatch/contracts';

/** What an invoice adds up from. Pure functions: the estimate and the invoice always agree. */

export interface PricedPlanPeriod {
  plan: string;
  priceMinor: number;
  startsAt: Date;
  endsAt: Date | null;
}

export const planName = (id: string) => PLANS[id as PlanId]?.name ?? id;

/** The calendar month (UTC) `at` falls in; `end` is the first moment of the next. */
export function monthOf(at: Date): { start: Date; end: Date } {
  const [year, month] = [at.getUTCFullYear(), at.getUTCMonth()];
  return { start: new Date(Date.UTC(year, month, 1)), end: new Date(Date.UTC(year, month + 1, 1)) };
}

const dayFormat = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' });
/** "Jan 1, 2027 – Jan 31, 2027"; `end` is exclusive. */
export const formatPeriod = (start: Date, end: Date) =>
  `${dayFormat.format(start)} – ${dayFormat.format(new Date(end.getTime() - 1))}`;

/** The part of the period each plan was in force. A period that is still open counts to its end. */
function shares(plans: PricedPlanPeriod[], start: Date, end: Date) {
  return plans
    .map((plan) => {
      const from = Math.max(plan.startsAt.getTime(), start.getTime());
      const to = Math.min(plan.endsAt?.getTime() ?? Infinity, end.getTime());
      return {
        ...plan,
        from: new Date(from),
        to: new Date(to),
        fraction: Math.max(0, to - from) / (end.getTime() - start.getTime()),
      };
    })
    .filter((plan) => plan.fraction > 0);
}

/** The invoice for a period: each plan by the time it was held. */
export function invoiceLines(input: { plans: PricedPlanPeriod[]; start: Date; end: Date }): {
  lines: InvoiceLine[];
  totalMinor: number;
} {
  const lines = shares(input.plans, input.start, input.end)
    .filter((p) => p.priceMinor > 0)
    .map((p): InvoiceLine => {
      const amountMinor = Math.round(p.priceMinor * p.fraction);
      const part = p.fraction < 1 ? ', part of the month' : '';
      return {
        kind: 'subscription',
        description: `${planName(p.plan)} plan, ${formatPeriod(p.from, p.to)}${part}`,
        quantity: 1,
        unitMinor: amountMinor,
        amountMinor,
      };
    });
  return { lines, totalMinor: lines.reduce((sum, line) => sum + line.amountMinor, 0) };
}
