import {
  DISTANCE_SURCHARGE,
  PLANS,
  type InvoiceLine,
  type InvoiceLineKind,
  type PlanId,
} from '@dishpatch/contracts';

/** What an invoice adds up from. Pure functions: the estimate and the invoice always agree. */

export interface PricedPlanPeriod {
  plan: string;
  priceMinor: number;
  includedDeliveries: number;
  startsAt: Date;
  endsAt: Date | null;
}

export interface PricedUsage {
  completedAt: Date;
  plan: string;
  feeMinor: number;
  extraKm: number;
  distanceSurchargeMinor: number;
  zoneName: string | null;
  zoneSurchargeMinor: number;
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

export function distanceSurcharge(distanceKm: number): { extraKm: number; minor: number } {
  const extraKm = Math.max(0, Math.ceil(distanceKm - DISTANCE_SURCHARGE.freeKm));
  return { extraKm, minor: extraKm * DISTANCE_SURCHARGE.perKmMinor };
}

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

/** Deliveries the period's plans cover: a plan held for part of it brings that part. */
export const includedDeliveries = (plans: PricedPlanPeriod[], start: Date, end: Date) =>
  Math.ceil(
    shares(plans, start, end).reduce((sum, p) => sum + p.includedDeliveries * p.fraction, 0) - 1e-6,
  );

/** The invoice for a period: plans by the time they were held, then deliveries, then surcharges. */
export function invoiceLines(input: {
  plans: PricedPlanPeriod[];
  usage: PricedUsage[];
  start: Date;
  end: Date;
}): { lines: InvoiceLine[]; totalMinor: number } {
  const { plans, start, end } = input;
  const lines: InvoiceLine[] = [];
  const add = (
    kind: InvoiceLineKind,
    description: string,
    quantity: number,
    unitMinor: number,
    amountMinor = quantity * unitMinor,
  ) => lines.push({ kind, description, quantity, unitMinor, amountMinor });

  for (const p of shares(plans, start, end)) {
    if (p.priceMinor === 0) continue;
    const amount = Math.round(p.priceMinor * p.fraction);
    const part = p.fraction < 1 ? ', part of the month' : '';
    add(
      'subscription',
      `${planName(p.plan)} plan, ${formatPeriod(p.from, p.to)}${part}`,
      1,
      amount,
    );
  }

  const usage = [...input.usage].sort((a, b) => a.completedAt.getTime() - b.completedAt.getTime());
  const covered = Math.min(usage.length, includedDeliveries(plans, start, end));
  if (covered > 0) add('included_deliveries', 'Deliveries included in your plan', covered, 0);

  const byFee = new Map<string, { plan: string; fee: number; count: number }>();
  for (const u of usage.slice(covered)) {
    const key = `${u.plan}:${u.feeMinor}`;
    const group = byFee.get(key) ?? { plan: u.plan, fee: u.feeMinor, count: 0 };
    group.count += 1;
    byFee.set(key, group);
  }
  for (const { plan, fee, count } of byFee.values()) {
    add('deliveries', `Deliveries on the ${planName(plan)} plan`, count, fee);
  }

  const extraKm = usage.reduce((sum, u) => sum + u.extraKm, 0);
  const distanceMinor = usage.reduce((sum, u) => sum + u.distanceSurchargeMinor, 0);
  if (extraKm > 0) {
    add(
      'distance_surcharge',
      `Long distance, per km beyond ${DISTANCE_SURCHARGE.freeKm} km`,
      extraKm,
      Math.round(distanceMinor / extraKm),
      distanceMinor,
    );
  }

  const byZone = new Map<string, { name: string; fee: number; count: number }>();
  for (const u of usage) {
    if (u.zoneSurchargeMinor === 0) continue;
    const name = u.zoneName ?? 'Zone';
    const key = `${name}:${u.zoneSurchargeMinor}`;
    const group = byZone.get(key) ?? { name, fee: u.zoneSurchargeMinor, count: 0 };
    group.count += 1;
    byZone.set(key, group);
  }
  for (const { name, fee, count } of byZone.values()) {
    add('zone_surcharge', `${name} zone surcharge`, count, fee);
  }

  return { lines, totalMinor: lines.reduce((sum, line) => sum + line.amountMinor, 0) };
}
