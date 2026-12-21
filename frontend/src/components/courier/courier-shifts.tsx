'use client';

import { CANCEL_CUTOFF_HOURS } from '@dishpatch/contracts';
import { Button } from '@dishpatch/ui/components/button';
import { FullPageMessage, FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { CalendarPlus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { toast } from 'sonner';
import { zoneDate } from '@/lib/workforce';
import {
  useCourierHomeQuery,
  useDropShiftMutation,
  useSignUpForShiftMutation,
} from '@/store/api/logistics-api';
import { ShiftCard } from './shift-card';
import { useCourier } from './use-courier';

/** The courier's booked shifts and the open ones in their area this week. */
export function CourierShifts() {
  const router = useRouter();
  const me = useCourier();
  const home = useCourierHomeQuery(undefined, { refetchOnFocus: true });
  const [signUp, signing] = useSignUpForShiftMutation();
  const [drop, dropping] = useDropShiftMutation();

  useEffect(() => {
    if (me.courier && me.courier.status !== 'active') router.replace('/courier');
    if (me.none) router.replace('/courier/apply');
  }, [me.courier, me.none, router]);

  if (home.isLoading || me.isLoading) return <FullPageSpinner />;
  if (!home.data) {
    return <FullPageMessage title="Couldn’t load shifts" description={errorMessage(home.error)} />;
  }
  const { upcoming, open } = home.data;

  // Open shifts grouped by day.
  const days = new Map<string, typeof open>();
  for (const shift of open) {
    const day = zoneDate(shift.startsAt, shift.timezone, { weekday: 'long' });
    days.set(day, [...(days.get(day) ?? []), shift]);
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start lg:gap-10">
      <section className="grid gap-3 lg:sticky lg:top-20">
        <h1 className="font-heading text-2xl font-semibold">Your shifts</h1>
        {upcoming.length === 0 ? (
          <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            You haven’t booked any shifts yet.
          </p>
        ) : (
          <ul className="grid gap-2">
            {upcoming.map((s) => (
              <li key={s.id}>
                <ShiftCard
                  shift={s}
                  action={
                    s.canCancel ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={dropping.isLoading}
                        onClick={() =>
                          void drop(s.id)
                            .unwrap()
                            .then(() => toast.success('Shift dropped'))
                            .catch((e: unknown) => toast.error(errorMessage(e)))
                        }
                      >
                        Drop
                      </Button>
                    ) : undefined
                  }
                />
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">
          You can drop a shift up to {CANCEL_CUTOFF_HOURS} hours before it starts.
        </p>
      </section>

      <section className="grid gap-4">
        <div>
          <h2 className="font-heading text-xl font-semibold">Open shifts</h2>
          <p className="text-sm text-muted-foreground">In your area over the next 7 days.</p>
        </div>
        {days.size === 0 ? (
          <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            No open shifts right now. New ones are usually published a week ahead.
          </p>
        ) : (
          [...days.entries()].map(([day, shifts]) => (
            <div key={day} className="grid gap-2">
              <h3 className="text-sm font-semibold text-muted-foreground">{day}</h3>
              <ul className="grid gap-2 xl:grid-cols-2">
                {shifts.map((s) => (
                  <li key={s.id}>
                    <ShiftCard
                      shift={s}
                      action={
                        <Button
                          size="sm"
                          disabled={signing.isLoading}
                          onClick={() =>
                            void signUp(s.id)
                              .unwrap()
                              .then(() => toast.success('Shift booked'))
                              .catch((e: unknown) => toast.error(errorMessage(e)))
                          }
                        >
                          <CalendarPlus /> Take
                        </Button>
                      }
                    />
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
