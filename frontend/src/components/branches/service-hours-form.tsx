'use client';

import { serviceHoursSchema, type ServiceHours } from '@dishpatch/contracts';
import { Clock } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { FormError } from '@dishpatch/ui/components/field';
import { SaveBar, SubmitButton, useSavedFlash } from '@/components/forms/form-section';
import { errorMessage } from '@dishpatch/ui/lib/api-error';
import { cn } from '@dishpatch/ui/lib/utils';
import { formatDuration, toMinutes, weeklyMinutes } from './hours';
import { DAY_NAMES, ServiceHoursEditor, sortHours, WEEK } from './service-hours-editor';

const DAY_MINUTES = 24 * 60;

/** One day's open ranges as segments on a 24-hour track. */
function DayTrack({
  ranges,
  className,
  highlight,
}: {
  ranges: ServiceHours;
  className?: string;
  highlight?: boolean;
}) {
  return (
    <div className={cn('relative overflow-hidden rounded-full bg-muted', className)}>
      {ranges.map((r, i) => {
        const start = toMinutes(r.opens);
        const end = toMinutes(r.closes);
        if (end <= start) return null;
        return (
          <span
            key={i}
            className={cn(
              'absolute inset-y-0 rounded-full transition-[left,width] duration-300',
              highlight === false ? 'bg-primary/55' : 'bg-primary',
            )}
            style={{
              left: `${(start / DAY_MINUTES) * 100}%`,
              width: `${((end - start) / DAY_MINUTES) * 100}%`,
            }}
          />
        );
      })}
    </div>
  );
}

/** The whole week on one card, updating as the hours change. */
function WeekGlance({
  hours,
  today,
  timezone,
}: {
  hours: ServiceHours;
  today?: number;
  timezone?: string;
}) {
  const days = new Set(hours.map((h) => h.day)).size;
  const total = weeklyMinutes(hours);
  return (
    <div className="rounded-2xl border bg-card p-5">
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Clock className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h3 className="text-base font-semibold">Week at a glance</h3>
          <p className="text-sm text-muted-foreground">
            {days === 0
              ? 'Closed every day'
              : `Open ${days === 7 ? 'every day' : `${days} day${days === 1 ? '' : 's'}`} · ${formatDuration(total)} a week`}
          </p>
        </div>
      </div>
      <div className="mt-5 grid gap-2.5" aria-hidden="true">
        {WEEK.map((day) => (
          <div key={day} className="grid grid-cols-[2.25rem_1fr] items-center gap-2">
            <span
              className={cn(
                'text-xs font-medium text-muted-foreground',
                today === day && 'font-semibold text-primary',
              )}
            >
              {DAY_NAMES[day]!.slice(0, 3)}
            </span>
            <DayTrack
              ranges={hours.filter((h) => h.day === day)}
              className={cn('h-2.5', today === day && 'ring-2 ring-primary/20')}
            />
          </div>
        ))}
        <div className="grid grid-cols-[2.25rem_1fr] gap-2">
          <span />
          <div className="flex justify-between text-[0.65rem] text-muted-foreground tabular-nums">
            {['12a', '6a', '12p', '6p', '12a'].map((h, i) => (
              <span key={i}>{h}</span>
            ))}
          </div>
        </div>
      </div>
      {timezone && (
        <p className="mt-4 border-t pt-3 text-xs text-muted-foreground">
          Times are local to the branch: {timezone.replaceAll('_', ' ')}.
        </p>
      )}
    </div>
  );
}

const same = (a: ServiceHours, b: ServiceHours) =>
  JSON.stringify(sortHours(a)) === JSON.stringify(sortHours(b));

export function ServiceHoursForm({
  initial,
  submitLabel,
  onSubmit,
  disabled,
  secondary,
  presets,
  today,
  timezone,
  trackChanges,
}: {
  initial: ServiceHours;
  submitLabel: string;
  onSubmit: (hours: ServiceHours) => Promise<unknown>;
  disabled?: boolean;
  secondary?: ReactNode;
  /** One-click starting points, e.g. "Lunch & dinner". */
  presets?: { label: string; description: string; hours: ServiceHours }[];
  /** Highlights this weekday (0 = Sunday). */
  today?: number;
  /** The branch's time zone, shown with the summary. */
  timezone?: string;
  /** Editing saved hours: say when there are unsaved changes, and save only then. */
  trackChanges?: boolean;
}) {
  const [hours, setHours] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [justSaved, flash] = useSavedFlash();
  const dirty = !same(hours, saved);

  async function save() {
    const result = serviceHoursSchema.safeParse(hours);
    if (!result.success) {
      setError(result.error.issues[0]?.message ?? 'Check the hours');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await onSubmit(result.data);
      setSaved(hours);
      flash();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      noValidate
      className="grid gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <FormError message={error} />

      {presets && !disabled && (
        <section className="grid gap-3">
          <h3 className="text-sm font-semibold">Start from a pattern</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            {presets.map((preset) => {
              const selected = same(preset.hours, hours);
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => setHours(preset.hours)}
                  aria-pressed={selected}
                  className={cn(
                    'group grid gap-3 rounded-2xl border bg-card p-4 text-left shadow-xs transition-[border-color,box-shadow,transform] hover:-translate-y-0.5 hover:border-input-hover focus-visible:ring-4 focus-visible:ring-primary/20 focus-visible:outline-none',
                    selected && 'border-primary bg-primary/5 ring-2 ring-primary/15',
                  )}
                >
                  <div className="grid gap-1" aria-hidden="true">
                    {WEEK.map((day) => (
                      <DayTrack
                        key={day}
                        ranges={preset.hours.filter((h) => h.day === day)}
                        className="h-1"
                        highlight={selected}
                      />
                    ))}
                  </div>
                  <span>
                    <span className="block font-medium">{preset.label}</span>
                    <span className="block text-xs text-muted-foreground">
                      {preset.description}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <ServiceHoursEditor
          value={hours}
          onChange={setHours}
          disabled={disabled || saving}
          today={today}
        />
        <div className="lg:sticky lg:top-6">
          <WeekGlance hours={hours} today={today} timezone={timezone} />
        </div>
      </div>

      {!disabled && (
        <SaveBar
          dirty={trackChanges ? dirty : undefined}
          note={trackChanges ? undefined : 'You can change these any time.'}
        >
          {secondary}
          <SubmitButton
            pending={saving}
            saved={justSaved && !dirty}
            disabled={trackChanges && !dirty}
          >
            {submitLabel}
          </SubmitButton>
        </SaveBar>
      )}
    </form>
  );
}
