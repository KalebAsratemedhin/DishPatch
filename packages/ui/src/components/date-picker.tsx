'use client';

import { Popover } from '@base-ui/react/popover';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { cn } from '../lib/utils';
import { Button } from './button';
import { popupPanel, triggerBox } from './control';

const pad = (n: number) => String(n).padStart(2, '0');
const toIso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromIso = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
};
const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

/** The 6×7 grid of dates shown for a month, Monday first. */
function monthGrid(year: number, month: number): Date[] {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, i) => new Date(year, month, 1 - offset + i));
}

/**
 * A date picker: a field that opens a month calendar. Values are local dates as "YYYY-MM-DD";
 * `min` and `max` limit the choice.
 */
export function DatePicker({
  id,
  value,
  onChange,
  min,
  max,
  placeholder = 'Pick a date',
  disabled,
  invalid,
  clearable,
  className,
}: {
  id?: string;
  value: string | null;
  onChange: (value: string | null) => void;
  min?: string;
  max?: string;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  clearable?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const today = toIso(new Date());
  const initial = fromIso(value ?? today);
  const [view, setView] = useState({ year: initial.getFullYear(), month: initial.getMonth() });

  const outOfRange = (iso: string) =>
    (min !== undefined && iso < min) || (max !== undefined && iso > max);
  const shift = (by: number) =>
    setView(({ year, month }) => {
      const d = new Date(year, month + by, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
  const pick = (iso: string | null) => {
    onChange(iso);
    setOpen(false);
  };

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        if (next) {
          const d = fromIso(value ?? today);
          setView({ year: d.getFullYear(), month: d.getMonth() });
        }
        setOpen(next);
      }}
    >
      <Popover.Trigger
        id={id}
        disabled={disabled}
        aria-invalid={invalid}
        className={cn(triggerBox, 'justify-start', className)}
      >
        <CalendarDays className="size-4 text-muted-foreground" />
        <span className={cn('truncate', !value && 'text-muted-foreground/70')}>
          {value
            ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(fromIso(value))
            : placeholder}
        </span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={8} align="start" className="z-50">
          <Popover.Popup className={cn(popupPanel, 'w-[18.5rem] p-3')}>
            <div className="mb-2 flex items-center justify-between">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Previous month"
                onClick={() => shift(-1)}
              >
                <ChevronLeft />
              </Button>
              <span className="font-heading text-base font-semibold" aria-live="polite">
                {new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(
                  new Date(view.year, view.month, 1),
                )}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Next month"
                onClick={() => shift(1)}
              >
                <ChevronRight />
              </Button>
            </div>
            <div className="grid grid-cols-7 gap-0.5 text-center" role="grid">
              {WEEKDAYS.map((d) => (
                <span key={d} className="pb-1 text-[0.68rem] font-semibold text-muted-foreground">
                  {d}
                </span>
              ))}
              {monthGrid(view.year, view.month).map((date) => {
                const iso = toIso(date);
                const inMonth = date.getMonth() === view.month;
                const selected = iso === value;
                return (
                  <button
                    key={iso}
                    type="button"
                    disabled={outOfRange(iso)}
                    aria-pressed={selected}
                    aria-label={new Intl.DateTimeFormat(undefined, { dateStyle: 'full' }).format(
                      date,
                    )}
                    onClick={() => pick(iso)}
                    className={cn(
                      'flex aspect-square items-center justify-center rounded-[0.6rem] text-sm tabular-nums transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:pointer-events-none disabled:opacity-30',
                      selected
                        ? 'bg-primary font-semibold text-primary-foreground'
                        : 'hover:bg-muted',
                      !inMonth && !selected && 'text-muted-foreground/50',
                      iso === today &&
                        !selected &&
                        'font-semibold text-primary ring-1 ring-primary/40',
                    )}
                  >
                    {date.getDate()}
                  </button>
                );
              })}
            </div>
            <div className="mt-3 flex justify-between border-t pt-3">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={outOfRange(today)}
                onClick={() => pick(today)}
              >
                Today
              </Button>
              {clearable && value && (
                <Button type="button" variant="ghost" size="xs" onClick={() => pick(null)}>
                  Clear
                </Button>
              )}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
