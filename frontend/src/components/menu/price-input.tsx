'use client';

import type { ComponentProps } from 'react';
import { Input } from '@dishpatch/ui/components/input';
import { currencySymbol } from '@dishpatch/ui/lib/money';
import { cn } from '@dishpatch/ui/lib/utils';

/** An amount field with the currency's symbol inside its start. */
export function PriceInput({
  currency,
  className,
  size = 'default',
  ...props
}: Omit<ComponentProps<typeof Input>, 'size'> & {
  currency: string;
  size?: 'default' | 'sm';
}) {
  const symbol = currencySymbol(currency);
  return (
    <div className="relative">
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute top-1/2 -translate-y-1/2 text-muted-foreground tabular-nums',
          size === 'sm' ? 'left-3 text-sm' : 'left-3.5',
        )}
      >
        {symbol}
      </span>
      <Input
        inputMode="decimal"
        autoComplete="off"
        className={cn('tabular-nums', size === 'sm' && 'h-9 rounded-lg text-sm', className)}
        style={{
          paddingLeft: `calc(${symbol.length}ch + ${size === 'sm' ? '1.25rem' : '1.5rem'})`,
        }}
        {...props}
      />
    </div>
  );
}
