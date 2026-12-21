import { Check, type LucideIcon } from 'lucide-react';
import { cn } from '../lib/utils';

export interface Choice<V extends string> {
  value: V;
  label: string;
  description?: string;
  icon?: LucideIcon;
}

/**
 * A short list of options as selectable cards: radios (one) or checkboxes (several). Native
 * inputs, so they work with FormData and the keyboard. Pass `value` and `onValueChange` for a
 * controlled radio group, or `defaultValue` for an uncontrolled one.
 */
export function ChoiceCards<V extends string>({
  name,
  options,
  type = 'radio',
  value,
  defaultValue,
  onValueChange,
  disabled,
  columns = 1,
  invalid,
}: {
  name: string;
  options: Choice<V>[];
  type?: 'radio' | 'checkbox';
  value?: V;
  defaultValue?: V | V[];
  onValueChange?: (value: V) => void;
  disabled?: boolean;
  columns?: 1 | 2 | 3;
  invalid?: boolean;
}) {
  const isDefault = (v: V) =>
    Array.isArray(defaultValue) ? defaultValue.includes(v) : defaultValue === v;

  return (
    <div
      className={cn(
        'grid gap-2',
        columns === 2 && 'sm:grid-cols-2',
        columns === 3 && 'sm:grid-cols-3',
      )}
    >
      {options.map(({ value: v, label, description, icon: Icon }) => (
        <label
          key={v}
          className={cn(
            'group relative flex cursor-pointer items-start gap-3 rounded-2xl border bg-input-bg p-3.5 shadow-xs transition-[border-color,background-color,box-shadow]',
            'hover:border-input-hover has-checked:border-primary has-checked:bg-primary/5 has-checked:ring-2 has-checked:ring-primary/15',
            'has-focus-visible:ring-4 has-focus-visible:ring-primary/20',
            'has-disabled:cursor-not-allowed has-disabled:opacity-60',
            invalid && 'border-destructive/60',
          )}
        >
          <input
            type={type}
            name={name}
            value={v}
            disabled={disabled}
            className="sr-only"
            {...(value !== undefined
              ? { checked: value === v, onChange: () => onValueChange?.(v) }
              : {
                  defaultChecked: isDefault(v),
                  onChange: () => onValueChange?.(v),
                })}
          />
          {Icon && (
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground transition-colors group-has-checked:bg-primary group-has-checked:text-primary-foreground">
              <Icon className="size-4" aria-hidden="true" />
            </span>
          )}
          <span className="grid min-w-0 flex-1 gap-0.5 self-center">
            <span className="text-sm font-medium">{label}</span>
            {description && (
              <span className="text-xs text-pretty text-muted-foreground">{description}</span>
            )}
          </span>
          <span
            aria-hidden="true"
            className={cn(
              'mt-0.5 flex size-[1.125rem] shrink-0 items-center justify-center border border-input bg-card text-primary-foreground transition-colors group-has-checked:border-primary group-has-checked:bg-primary',
              type === 'radio' ? 'rounded-full' : 'rounded-md',
            )}
          >
            {type === 'radio' ? (
              <span className="size-1.5 scale-0 rounded-full bg-primary-foreground transition-transform group-has-checked:scale-100" />
            ) : (
              <Check
                className="size-3 scale-0 transition-transform group-has-checked:scale-100"
                strokeWidth={3}
              />
            )}
          </span>
        </label>
      ))}
    </div>
  );
}
