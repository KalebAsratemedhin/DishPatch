'use client';

import { Button, buttonVariants } from '@dishpatch/ui/components/button';
import { FullPageMessage, FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { cn } from '@dishpatch/ui/lib/utils';
import { Coffee, LogIn, LogOut, Play } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { toast } from 'sonner';
import { useNow } from '@/components/orders/use-now';
import { AVAILABILITY_LABELS, shiftHours } from '@/lib/workforce';
import {
  useClockInMutation,
  useClockOutMutation,
  useCourierHomeQuery,
  useSetAvailabilityMutation,
} from '@/store/api/logistics-api';
import { OnboardingStatus } from './onboarding-status';
import { ShiftCard } from './shift-card';
import { useCourier } from './use-courier';
import { WorkPanel } from './work-panel';

const elapsed = (from: string, now: number) => {
  const minutes = Math.max(0, Math.floor((now - new Date(from).getTime()) / 60_000));
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
};

/** The courier's landing page: onboarding until active, then today's work. */
export function CourierToday() {
  const router = useRouter();
  const me = useCourier();

  useEffect(() => {
    if (me.none) router.replace('/courier/apply');
  }, [me.none, router]);

  if (me.staff) {
    return (
      <FullPageMessage
        title="This area is for couriers"
        description="Your Dishpatch staff account works in the ops console."
        action={
          <Link href="/ops" className={buttonVariants()}>
            Go to the ops console
          </Link>
        }
      />
    );
  }
  if (me.isLoading || me.none) return <FullPageSpinner />;
  if (!me.courier) {
    return (
      <FullPageMessage title="Couldn’t load your account" description={errorMessage(me.error)} />
    );
  }
  if (me.courier.status !== 'active') return <OnboardingStatus courier={me.courier} />;
  return <Today />;
}

function Today() {
  const home = useCourierHomeQuery(undefined, { pollingInterval: 60_000, refetchOnFocus: true });
  const [clockIn, clockingIn] = useClockInMutation();
  const [clockOut, clockingOut] = useClockOutMutation();
  const [setAvailability, switching] = useSetAvailabilityMutation();
  const now = useNow(30_000);

  if (home.isLoading) return <FullPageSpinner />;
  if (!home.data) {
    return (
      <FullPageMessage title="Couldn’t load your shifts" description={errorMessage(home.error)} />
    );
  }
  const { courier, current, upcoming } = home.data;
  const next = upcoming[0];
  const run = (action: Promise<unknown>, done: string) =>
    void action.then(
      () => toast.success(done),
      (error: unknown) => toast.error(errorMessage(error)),
    );

  const tone = {
    available: 'from-success/25 to-success/5 ring-success/30',
    break: 'from-warning/25 to-warning/5 ring-warning/30',
    on_delivery: 'from-primary/25 to-primary/5 ring-primary/30',
    offline: 'from-muted to-background ring-border',
  }[courier.availability];

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-start lg:gap-8">
      <div className="grid gap-6">
        {current && <WorkPanel />}
        <section
          className={cn('grid gap-4 rounded-3xl bg-gradient-to-b p-6 ring-1 sm:p-8', tone)}
          aria-live="polite"
        >
          <p className="text-sm text-muted-foreground">Hi {courier.name.split(' ')[0]}, you’re</p>
          <p className="flex items-center gap-3 font-heading text-4xl font-semibold sm:text-5xl">
            <span
              aria-hidden
              className={cn(
                'size-3.5 rounded-full',
                courier.availability === 'available' && 'animate-pulse bg-success',
                courier.availability === 'break' && 'bg-warning',
                courier.availability === 'offline' && 'bg-muted-foreground/40',
                courier.availability === 'on_delivery' && 'bg-primary',
              )}
            />
            {AVAILABILITY_LABELS[courier.availability].toLowerCase()}
          </p>

          {current ? (
            <>
              <p className="text-sm">
                On shift {shiftHours(current.startsAt, current.endsAt, current.timezone)} in{' '}
                {current.zoneName}
                {current.assignment?.clockedInAt &&
                  ` · clocked in ${elapsed(current.assignment.clockedInAt, now)} ago`}
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {courier.availability === 'break' ? (
                  <Button
                    size="lg"
                    disabled={switching.isLoading}
                    onClick={() => run(setAvailability('available').unwrap(), 'Back online')}
                  >
                    <Play /> Back online
                  </Button>
                ) : (
                  <Button
                    size="lg"
                    variant="outline"
                    disabled={switching.isLoading || courier.availability === 'on_delivery'}
                    onClick={() => run(setAvailability('break').unwrap(), 'Enjoy your break')}
                  >
                    <Coffee /> Take a break
                  </Button>
                )}
                <Button
                  size="lg"
                  variant="outline"
                  disabled={clockingOut.isLoading || courier.availability === 'on_delivery'}
                  onClick={() => run(clockOut().unwrap(), 'Clocked out. Thanks for today!')}
                >
                  <LogOut /> Clock out
                </Button>
              </div>
            </>
          ) : next?.canClockIn ? (
            <>
              <p className="text-sm">
                Your shift {shiftHours(next.startsAt, next.endsAt, next.timezone)} is open for
                clock-in.
              </p>
              <Button
                size="lg"
                className="h-14 text-base"
                disabled={clockingIn.isLoading}
                onClick={() => run(clockIn(next.id).unwrap(), 'Clocked in. Ride safe!')}
              >
                <LogIn /> Clock in and go online
              </Button>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              {next
                ? 'You can clock in 15 minutes before your next shift.'
                : 'You have no shifts coming up. Pick one to start earning.'}
            </p>
          )}
        </section>
      </div>

      <section className="grid gap-3">
        <div className="flex items-end justify-between">
          <h2 className="font-heading text-xl font-semibold">Coming up</h2>
          <Link href="/courier/shifts" className="text-sm font-medium text-primary hover:underline">
            Find shifts
          </Link>
        </div>
        {upcoming.length === 0 ? (
          <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            No shifts booked.{' '}
            <Link href="/courier/shifts" className="font-medium text-primary hover:underline">
              See open shifts
            </Link>
          </p>
        ) : (
          <ul className="grid gap-2">
            {upcoming.slice(0, 3).map((s) => (
              <li key={s.id}>
                <ShiftCard shift={s} highlight={s.canClockIn} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
