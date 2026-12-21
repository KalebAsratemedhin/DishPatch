'use client';

import { Popover } from '@base-ui/react/popover';
import { Clock } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatTime, from12h, to12h, type Period } from '../lib/time';
import { cn } from '../lib/utils';
import { popupPanel, triggerBox } from './control';

const pad = (n: number) => String(n).padStart(2, '0');

function Column<T extends string | number>({
  label,
  values,
  selected,
  format = (v) => (typeof v === 'number' ? pad(v) : v),
  isDisabled,
  onPick,
  scrolls = true,
}: {
  label: string;
  values: T[];
  selected: T;
  format?: (value: T) => string;
  isDisabled?: (value: T) => boolean;
  onPick: (value: T) => void;
  /** Long lists scroll (scrollbar hidden, edges faded); short ones don't. */
  scrolls?: boolean;
}) {
  return (
    <div className="grid min-w-16 content-start gap-1">
      <span className="px-2 pb-1 text-center text-[0.68rem] font-semibold tracking-wide text-muted-foreground uppercase">
        {label}
      </span>
      <div
        role="listbox"
        aria-label={label}
        data-column
        className={cn(
          'grid gap-0.5 px-0.5',
          scrolls &&
            'max-h-56 overflow-y-auto overscroll-contain py-2 [scrollbar-width:none] [mask-image:linear-gradient(to_bottom,transparent,black_1rem,black_calc(100%-1rem),transparent)] [&::-webkit-scrollbar]:hidden',
        )}
      >
        {values.map((v) => {
          const active = v === selected;
          return (
            <button
              key={v}
              type="button"
              role="option"
              aria-selected={active}
              data-selected={active || undefined}
              disabled={isDisabled?.(v)}
              onClick={() => onPick(v)}
              className={cn(
                'h-9 shrink-0 rounded-[0.6rem] px-3 text-sm font-medium tabular-nums transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-30',
                active ? 'bg-primary text-primary-foreground' : 'hover:bg-muted',
              )}
            >
              {format(v)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const Divider = () => <div className="w-px self-stretch bg-border" />;

/**
 * A time picker in a popover. Values are always 24-hour "HH:MM"; by default it shows and picks
 * 12-hour time with AM/PM (`hourCycle={24}` for 00–23). `endOfDay` is for closing times: midnight
 * at the end of the day (12:00 AM, or 24:00) is "24:00".
 */
export function TimePicker({
  value,
  onChange,
  minuteStep = 5,
  hourCycle = 12,
  endOfDay,
  disabled,
  invalid,
  'aria-label': ariaLabel,
  variant = 'field',
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  minuteStep?: number;
  hourCycle?: 12 | 24;
  endOfDay?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  'aria-label'?: string;
  /** `field`: a full-size control. `inline`: borderless, for use inside another control. */
  variant?: 'field' | 'inline';
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const [h = 0, m = 0] = value.split(':').map(Number);
  const twelve = to12h(value);

  // Keep an off-step minute (e.g. 23:59) selectable.
  const minutes = [
    ...new Set([...Array.from({ length: 60 / minuteStep }, (_, i) => i * minuteStep), m]),
  ].sort((a, b) => a - b);

  const display = hourCycle === 12 ? formatTime(value) : value;

  // Bring the selected values into view when opening.
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() =>
      panel.current
        ?.querySelectorAll('[data-column] [data-selected]')
        .forEach((el) => el.scrollIntoView({ block: 'center' })),
    );
    return () => cancelAnimationFrame(frame);
  }, [open]);

  const set12 = (hour: number, minute: number, period: Period) =>
    onChange(from12h(hour, minute, period, endOfDay));

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        disabled={disabled}
        aria-label={ariaLabel ? `${ariaLabel}: ${display}` : undefined}
        aria-invalid={invalid}
        className={cn(
          variant === 'field'
            ? cn(triggerBox, 'w-auto justify-start')
            : 'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium whitespace-nowrap outline-none hover:bg-muted focus-visible:bg-primary/10 disabled:cursor-not-allowed data-popup-open:bg-primary/10 data-popup-open:text-primary',
          className,
        )}
      >
        {variant === 'field' && <Clock className="size-4 text-muted-foreground" />}
        <span className="tabular-nums">{display}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={8} className="z-50">
          <Popover.Popup ref={panel} className={cn(popupPanel, 'p-2')}>
            {hourCycle === 12 ? (
              <div className="flex gap-1">
                <Column
                  label="Hour"
                  values={[12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]}
                  selected={twelve.hour}
                  format={String}
                  onPick={(hour) => set12(hour, twelve.minute, twelve.period)}
                />
                <Divider />
                <Column
                  label="Min"
                  values={minutes}
                  selected={twelve.minute}
                  onPick={(minute) => {
                    set12(twelve.hour, minute, twelve.period);
                    setOpen(false);
                  }}
                />
                <Divider />
                <Column<Period>
                  label="AM/PM"
                  values={['AM', 'PM']}
                  selected={twelve.period}
                  scrolls={false}
                  onPick={(period) => set12(twelve.hour, twelve.minute, period)}
                />
              </div>
            ) : (
              <div className="flex gap-1">
                <Column
                  label="Hour"
                  values={Array.from({ length: endOfDay ? 25 : 24 }, (_, i) => i)}
                  selected={h}
                  onPick={(hour) => onChange(`${pad(hour)}:${hour === 24 ? '00' : pad(m)}`)}
                />
                <Divider />
                <Column
                  label="Min"
                  values={minutes}
                  selected={m}
                  isDisabled={(minute) => h === 24 && minute !== 0}
                  onPick={(minute) => {
                    onChange(`${pad(h)}:${pad(minute)}`);
                    setOpen(false);
                  }}
                />
              </div>
            )}
            {endOfDay && value === '24:00' && (
              <p className="mt-2 border-t px-2 pt-2 text-center text-xs text-muted-foreground">
                Midnight, at the end of the day
              </p>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
