'use client';

import type { ReportDay } from '@dishpatch/contracts';
import { minorDigits } from '@dishpatch/ui/lib/money';
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { axisNumber, longDay, percent, shortDay, type Metric } from '@/lib/reports';

const HEIGHT = 240;
const TOP = 12;
const BOTTOM = 28;
const LEFT = 48;
const RIGHT = 12;

/** Round axis steps covering 0…max, about four of them. */
function ticksFor(max: number, wholeOnly: boolean): number[] {
  if (max <= 0) return [0, 1];
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  let step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough)!;
  if (wholeOnly) step = Math.max(1, Math.ceil(step));
  const count = Math.ceil(max / step);
  return Array.from({ length: count + 1 }, (_, i) => Number((i * step).toPrecision(12)));
}

/** One figure per day as a line. Hover, or focus and use the arrow keys, for a day's value. */
export function TrendChart({
  days,
  metric,
  currency,
}: {
  days: ReportDay[];
  metric: Metric;
  currency: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = box.current!;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    setWidth(el.clientWidth);
    return () => observer.disconnect();
  }, []);

  const isMoney = metric.id === 'revenue' || metric.id === 'average';
  const isRate = metric.format === percent;
  const unit = isMoney ? 10 ** minorDigits(currency) : 1;
  const values = days.map((day) => {
    const value = metric.of(day);
    return value === null ? null : value / unit;
  });
  const highest = Math.max(0, ...values.map((v) => v ?? 0));
  const ticks = isRate ? [0, 0.25, 0.5, 0.75, 1] : ticksFor(highest, metric.id === 'orders');
  const top = ticks.at(-1)!;

  const plot = { w: Math.max(0, width - LEFT - RIGHT), h: HEIGHT - TOP - BOTTOM };
  const x = (i: number) =>
    LEFT + (days.length === 1 ? plot.w / 2 : (i / (days.length - 1)) * plot.w);
  const y = (value: number) => TOP + plot.h - (value / top) * plot.h;

  // Days without a value break the line.
  const runs: number[][] = [];
  values.forEach((value, i) => {
    if (value === null) return;
    if (i > 0 && values[i - 1] !== null) runs.at(-1)!.push(i);
    else runs.push([i]);
  });
  const line = (run: number[]) =>
    run.map((i, n) => `${n ? 'L' : 'M'}${x(i)},${y(values[i]!)}`).join('');

  const labelEvery = Math.max(1, Math.ceil(days.length / Math.max(1, Math.floor(plot.w / 72))));
  const shown = active !== null && active < days.length ? active : null;

  const point = (event: PointerEvent) => {
    const at = event.clientX - box.current!.getBoundingClientRect().left - LEFT;
    const i = Math.round((at / Math.max(1, plot.w)) * (days.length - 1));
    setActive(Math.min(days.length - 1, Math.max(0, i)));
  };
  const step = (event: KeyboardEvent) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!move) return;
    event.preventDefault();
    setActive((i) => Math.min(days.length - 1, Math.max(0, (i ?? days.length - 1) + move)));
  };
  const read = (i: number) => metric.format(metric.of(days[i]!), currency);

  return (
    <div
      ref={box}
      className="relative w-full touch-pan-y rounded-lg outline-none focus-visible:ring-4 focus-visible:ring-ring/25"
      style={{ height: HEIGHT }}
      tabIndex={0}
      role="group"
      aria-label={`${metric.label} per day. Use the left and right arrow keys to read each day.`}
      onPointerMove={point}
      onPointerDown={point}
      onPointerLeave={() => setActive(null)}
      onFocus={(e) => e.target.matches(':focus-visible') && setActive(days.length - 1)}
      onBlur={() => setActive(null)}
      onKeyDown={step}
    >
      {width > 0 && (
        <svg width={width} height={HEIGHT} aria-hidden className="block text-[0.7rem]">
          {ticks.map((tick) => (
            <g key={tick}>
              <line x1={LEFT} x2={width - RIGHT} y1={y(tick)} y2={y(tick)} stroke="var(--border)" />
              <text
                x={LEFT - 8}
                y={y(tick)}
                dy="0.32em"
                textAnchor="end"
                className="fill-muted-foreground tabular-nums"
              >
                {isRate ? percent(tick) : axisNumber(tick)}
              </text>
            </g>
          ))}
          {days.map((day, i) =>
            // Counted back from the last day, which always has its label.
            (days.length - 1 - i) % labelEvery === 0 ? (
              <text
                key={day.date}
                x={x(i)}
                y={HEIGHT - 8}
                textAnchor={i === days.length - 1 && days.length > 1 ? 'end' : 'middle'}
                className="fill-muted-foreground"
              >
                {shortDay(day.date)}
              </text>
            ) : null,
          )}
          {runs.map((run) =>
            run.length === 1 ? (
              <circle
                key={run[0]}
                cx={x(run[0]!)}
                cy={y(values[run[0]!]!)}
                r={4}
                fill="var(--chart-1)"
              />
            ) : (
              <g key={run[0]}>
                <path
                  d={`${line(run)}L${x(run.at(-1)!)},${y(0)}L${x(run[0]!)},${y(0)}Z`}
                  fill="var(--chart-1)"
                  opacity={0.1}
                />
                <path
                  d={line(run)}
                  fill="none"
                  stroke="var(--chart-1)"
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </g>
            ),
          )}
          {shown !== null && (
            <>
              <line
                x1={x(shown)}
                x2={x(shown)}
                y1={TOP}
                y2={TOP + plot.h}
                stroke="var(--muted-foreground)"
                opacity={0.5}
              />
              {values[shown] != null && (
                <circle
                  cx={x(shown)}
                  cy={y(values[shown]!)}
                  r={5}
                  fill="var(--chart-1)"
                  stroke="var(--card)"
                  strokeWidth={2}
                />
              )}
            </>
          )}
        </svg>
      )}
      <div aria-live="polite">
        {shown !== null && (
          <div
            className="pointer-events-none absolute top-0 z-10 rounded-lg border bg-popover px-3 py-2 text-popover-foreground shadow-md"
            style={
              x(shown) > width / 2 ? { right: width - x(shown) + 12 } : { left: x(shown) + 12 }
            }
          >
            <p className="font-semibold whitespace-nowrap">{read(shown)}</p>
            <p className="text-xs whitespace-nowrap text-muted-foreground">
              {longDay(days[shown]!.date)}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
