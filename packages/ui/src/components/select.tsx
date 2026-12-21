'use client';

import { Select as SelectPrimitive } from '@base-ui/react/select';
import { Check, ChevronsUpDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../lib/utils';
import { popupItem, popupPanel, triggerBox } from './control';

export interface SelectOption<V extends string = string> {
  value: V;
  label: string;
  /** A second line under the label, in the list only. */
  description?: string;
  disabled?: boolean;
}

export interface SelectGroup<V extends string = string> {
  label: string;
  options: SelectOption<V>[];
}

const isGroup = <V extends string>(
  item: SelectOption<V> | SelectGroup<V>,
): item is SelectGroup<V> => 'options' in item;

/**
 * A dropdown with the app's look, keyboard support and a form value (via `name`). Controlled with
 * `value` and `onValueChange`, or uncontrolled with `defaultValue`. Items can be grouped.
 */
export function Select<V extends string = string>({
  id,
  name,
  options,
  value,
  defaultValue,
  onValueChange,
  placeholder = 'Choose…',
  disabled,
  size = 'default',
  className,
  'aria-label': ariaLabel,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedBy,
}: {
  id?: string;
  name?: string;
  options: (SelectOption<V> | SelectGroup<V>)[];
  value?: V | null;
  defaultValue?: V | null;
  onValueChange?: (value: V) => void;
  placeholder?: string;
  disabled?: boolean;
  size?: 'default' | 'sm';
  className?: string;
  'aria-label'?: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}) {
  const flat = options.flatMap((o) => (isGroup(o) ? o.options : [o]));
  const items = flat.map((o) => ({ value: o.value, label: o.label }));

  const renderItem = (option: SelectOption<V>) => (
    <SelectPrimitive.Item
      key={option.value}
      value={option.value}
      disabled={option.disabled}
      className={cn(popupItem, 'pr-9')}
    >
      <span className="grid min-w-0">
        <SelectPrimitive.ItemText className="truncate">{option.label}</SelectPrimitive.ItemText>
        {option.description && (
          <span className="truncate text-xs font-normal text-muted-foreground">
            {option.description}
          </span>
        )}
      </span>
      <SelectPrimitive.ItemIndicator className="absolute right-3 text-primary">
        <Check className="size-4" />
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  );

  return (
    <SelectPrimitive.Root
      id={id}
      name={name}
      items={items}
      value={value}
      defaultValue={defaultValue}
      onValueChange={(next) => next !== null && onValueChange?.(next as V)}
      disabled={disabled}
      modal={false}
    >
      <SelectPrimitive.Trigger
        data-slot="select-trigger"
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        className={cn(triggerBox, size === 'sm' && 'h-9 rounded-[0.7rem] px-3 text-sm', className)}
      >
        <SelectPrimitive.Value
          placeholder={placeholder}
          className="truncate data-placeholder:text-muted-foreground/70"
        />
        <SelectPrimitive.Icon className="shrink-0 text-muted-foreground">
          <ChevronsUpDown className="size-4" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Positioner
          sideOffset={6}
          alignItemWithTrigger={false}
          className="z-50 outline-none"
        >
          <SelectPrimitive.Popup
            className={cn(popupPanel, 'w-(--anchor-width) min-w-48 max-w-(--available-width)')}
          >
            <SelectPrimitive.List className="max-h-[min(20rem,var(--available-height))] overflow-y-auto overscroll-contain">
              {options.map((option) =>
                isGroup(option) ? (
                  <SelectPrimitive.Group key={option.label} className="py-1 first:pt-0">
                    <SelectPrimitive.GroupLabel className="px-3 pt-1.5 pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                      {option.label}
                    </SelectPrimitive.GroupLabel>
                    {option.options.map(renderItem)}
                  </SelectPrimitive.Group>
                ) : (
                  renderItem(option)
                ),
              )}
            </SelectPrimitive.List>
          </SelectPrimitive.Popup>
        </SelectPrimitive.Positioner>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}

/** A label for a small "empty" or helper message inside popups. */
export function PopupNote({ children }: { children: ReactNode }) {
  return <div className="px-3 py-6 text-center text-sm text-muted-foreground">{children}</div>;
}
