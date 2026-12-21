'use client';

import type { RatingSummary } from '@dishpatch/contracts';
import { cn } from '@dishpatch/ui/lib/utils';
import { Star } from 'lucide-react';
import { useId, useState } from 'react';

/** Five stars filled to `value` (halves and all), for reading. */
export function Stars({ value, className }: { value: number; className?: string }) {
  return (
    <span
      className={cn('relative inline-flex shrink-0', className)}
      role="img"
      aria-label={`${value} out of 5`}
    >
      <span className="flex text-border">
        {[0, 1, 2, 3, 4].map((i) => (
          <Star key={i} className="size-[1em] fill-current" aria-hidden />
        ))}
      </span>
      <span
        className="absolute inset-y-0 left-0 flex overflow-hidden text-saffron"
        style={{ width: `${(Math.max(0, Math.min(5, value)) / 5) * 100}%` }}
      >
        {[0, 1, 2, 3, 4].map((i) => (
          <Star key={i} className="size-[1em] shrink-0 fill-current" aria-hidden />
        ))}
      </span>
    </span>
  );
}

/** "★ 4.6 (23)", compact, or nothing without ratings. */
export function RatingPill({
  rating,
  className,
  onDark = false,
}: {
  rating: RatingSummary | null | undefined;
  className?: string;
  onDark?: boolean;
}) {
  if (!rating || rating.count === 0) return null;
  return (
    <span
      className={cn('inline-flex items-center gap-1 text-sm font-medium tabular-nums', className)}
      aria-label={`Rated ${rating.average} out of 5 from ${rating.count} ${rating.count === 1 ? 'rating' : 'ratings'}`}
    >
      <Star className="size-3.5 fill-saffron text-saffron" aria-hidden />
      {rating.average.toFixed(1)}
      <span className={cn('font-normal', onDark ? 'text-cream/60' : 'text-muted-foreground')}>
        ({rating.count})
      </span>
    </span>
  );
}

const WORDS = ['Awful', 'Not great', 'OK', 'Good', 'Excellent'];

/** Picking 1–5 stars: a radio group, so it works with the keyboard and screen readers. */
export function StarInput({
  value,
  onChange,
  label,
  size = 'md',
  invalid,
}: {
  value: number;
  onChange: (value: number) => void;
  label: string;
  size?: 'sm' | 'md' | 'lg';
  invalid?: boolean;
}) {
  const name = useId();
  const [hover, setHover] = useState(0);
  const shown = hover || value;
  const star = { sm: 'size-5', md: 'size-7', lg: 'size-9' }[size];
  return (
    <div className="flex items-center gap-3">
      <div
        role="radiogroup"
        aria-label={label}
        aria-invalid={invalid || undefined}
        className="flex"
        onMouseLeave={() => setHover(0)}
      >
        {[1, 2, 3, 4, 5].map((n) => (
          <label
            key={n}
            className="cursor-pointer rounded-md p-0.5 has-focus-visible:ring-4 has-focus-visible:ring-primary/25"
            onMouseEnter={() => setHover(n)}
          >
            <input
              type="radio"
              name={name}
              value={n}
              checked={value === n}
              onChange={() => onChange(n)}
              className="sr-only"
              aria-label={`${n} ${n === 1 ? 'star' : 'stars'}: ${WORDS[n - 1]}`}
            />
            <Star
              aria-hidden
              className={cn(
                star,
                'transition-[color,transform] duration-100',
                n <= shown ? 'fill-saffron text-saffron' : 'text-border',
                hover === n && 'scale-110',
                invalid && !value && 'text-destructive/50',
              )}
            />
          </label>
        ))}
      </div>
      {size !== 'sm' && (
        <span className="text-sm text-muted-foreground" aria-hidden>
          {shown ? WORDS[shown - 1] : ''}
        </span>
      )}
    </div>
  );
}
