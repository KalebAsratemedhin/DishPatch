'use client';

import { Combobox } from '@base-ui/react/combobox';
import { Check, ChevronsUpDown, Search } from 'lucide-react';
import { useMemo } from 'react';
import { cn } from '../lib/utils';
import { controlBox, popupItem, popupPanel } from './control';
import { PopupNote, type SelectOption } from './select';

/**
 * A dropdown you can type into to filter, for long lists (e.g. time zones). Controlled with
 * `value` and `onValueChange`.
 */
export function SearchSelect<V extends string = string>({
  id,
  options,
  value,
  onValueChange,
  placeholder = 'Search…',
  emptyMessage = 'Nothing matches that.',
  disabled,
  className,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedBy,
}: {
  id?: string;
  options: SelectOption<V>[];
  value: V | null;
  onValueChange: (value: V) => void;
  placeholder?: string;
  emptyMessage?: string;
  disabled?: boolean;
  className?: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}) {
  const selected = useMemo(() => options.find((o) => o.value === value) ?? null, [options, value]);

  return (
    <Combobox.Root
      items={options}
      value={selected}
      onValueChange={(next) => next && onValueChange((next as SelectOption<V>).value)}
      isItemEqualToValue={(a, b) => a.value === b.value}
      itemToStringLabel={(item) => item.label}
      disabled={disabled}
      autoHighlight
    >
      <div data-slot="search-select" className={cn('group/search relative', className)}>
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground transition-colors group-focus-within/search:text-primary"
        />
        <Combobox.Input
          id={id}
          placeholder={placeholder}
          aria-invalid={ariaInvalid}
          aria-describedby={ariaDescribedBy}
          className={cn(controlBox, 'pr-10 pl-10')}
          onFocus={(e) => e.currentTarget.select()}
        />
        <Combobox.Trigger
          aria-label="Show options"
          className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground"
        >
          <ChevronsUpDown className="size-4" />
        </Combobox.Trigger>
      </div>
      <Combobox.Portal>
        <Combobox.Positioner sideOffset={6} className="z-50 outline-none">
          <Combobox.Popup
            className={cn(popupPanel, 'w-(--anchor-width) min-w-56 max-w-(--available-width)')}
          >
            <Combobox.Empty>
              <PopupNote>{emptyMessage}</PopupNote>
            </Combobox.Empty>
            <Combobox.List className="max-h-[min(20rem,var(--available-height))] overflow-y-auto overscroll-contain data-empty:p-0">
              {(option: SelectOption<V>) => (
                <Combobox.Item key={option.value} value={option} className={cn(popupItem, 'pr-9')}>
                  <span className="truncate">{option.label}</span>
                  <Combobox.ItemIndicator className="absolute right-3 text-primary">
                    <Check className="size-4" />
                  </Combobox.ItemIndicator>
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}
