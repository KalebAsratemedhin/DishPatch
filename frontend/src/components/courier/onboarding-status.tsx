'use client';

import { PIPELINE_STATUSES, type Courier } from '@dishpatch/contracts';
import { buttonVariants } from '@dishpatch/ui/components/button';
import { cn } from '@dishpatch/ui/lib/utils';
import { Check, CircleAlert, PauseCircle } from 'lucide-react';
import Link from 'next/link';
import { STATUS_LABELS, STEP_HELP, VEHICLE_LABELS } from '@/lib/workforce';
import { DocumentsList } from './documents';

const STEPS = [...PIPELINE_STATUSES, 'active'] as const;

/** Where an applicant is in onboarding, and what they need to do. */
export function OnboardingStatus({ courier }: { courier: Courier }) {
  if (courier.status === 'rejected' || courier.status === 'suspended') {
    const suspended = courier.status === 'suspended';
    return (
      <div className="grid max-w-2xl gap-5">
        <div className="grid gap-3 rounded-3xl border border-destructive/30 bg-destructive/5 p-6">
          {suspended ? (
            <PauseCircle className="size-8 text-destructive" />
          ) : (
            <CircleAlert className="size-8 text-destructive" />
          )}
          <h1 className="font-heading text-2xl font-semibold">
            {suspended ? 'Your account is paused' : 'Your application wasn’t accepted'}
          </h1>
          {courier.statusNote && <p>{courier.statusNote}</p>}
          <p className="text-sm text-muted-foreground">
            {suspended
              ? 'You can’t take shifts while it’s paused. Contact the Dishpatch team to talk it through.'
              : 'If things have changed, you can apply again.'}
          </p>
        </div>
        {!suspended && (
          <Link href="/courier/apply" className={buttonVariants({ size: 'lg' })}>
            Apply again
          </Link>
        )}
      </div>
    );
  }

  const at = STEPS.indexOf(courier.status as (typeof STEPS)[number]);
  return (
    <div className="grid gap-6">
      <div>
        <p className="text-sm text-muted-foreground">Your application</p>
        <h1 className="font-heading text-3xl font-semibold">{STATUS_LABELS[courier.status]}</h1>
        <p className="mt-1 text-muted-foreground">{STEP_HELP[courier.status]}</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start lg:gap-8">
        <div className="grid gap-4 lg:sticky lg:top-20">
          <ol className="grid gap-0 rounded-3xl border bg-card p-5">
            {STEPS.map((step, i) => {
              const done = i < at;
              const current = i === at;
              return (
                <li key={step} className="relative flex gap-3 pb-5 last:pb-0">
                  {i < STEPS.length - 1 && (
                    <span
                      aria-hidden
                      className={cn(
                        'absolute top-7 left-[13px] h-[calc(100%-1.75rem)] w-0.5',
                        done ? 'bg-primary' : 'bg-border',
                      )}
                    />
                  )}
                  <span
                    className={cn(
                      'relative flex size-7 shrink-0 items-center justify-center rounded-full border-2 text-xs font-semibold',
                      done && 'border-primary bg-primary text-primary-foreground',
                      current && 'border-primary text-primary',
                    )}
                  >
                    {done ? <Check className="size-4" /> : i + 1}
                  </span>
                  <span className={cn('pt-0.5', !done && !current && 'text-muted-foreground')}>
                    <span className="font-medium">{STATUS_LABELS[step]}</span>
                  </span>
                </li>
              );
            })}
          </ol>

          <dl className="grid grid-cols-2 gap-3 rounded-2xl bg-muted/50 p-4 text-sm">
            <div>
              <dt className="text-muted-foreground">Area</dt>
              <dd className="font-medium">{courier.zone.name}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Vehicle</dt>
              <dd className="font-medium">{VEHICLE_LABELS[courier.vehicle]}</dd>
            </div>
          </dl>
        </div>

        <section className="grid gap-3">
          <div>
            <h2 className="font-heading text-xl font-semibold">Your documents</h2>
            <p className="text-sm text-muted-foreground">
              Clear photos or PDFs. Only the Dishpatch team can see them.
            </p>
          </div>
          <DocumentsList courier={courier} />
        </section>
      </div>
    </div>
  );
}
