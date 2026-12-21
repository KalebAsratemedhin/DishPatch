'use client';

import { Eye, EyeOff } from 'lucide-react';
import { useState, type ComponentProps } from 'react';
import { Input } from '@dishpatch/ui/components/input';
import { cn } from '@dishpatch/ui/lib/utils';

/** 0: empty; 1: too short; 2: okay; 3: good; 4: strong. Length matters most. */
function strengthOf(password: string): 0 | 1 | 2 | 3 | 4 {
  if (!password) return 0;
  if (password.length < 10) return 1;
  const variety = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(password)).length;
  return Math.min(4, 2 + (password.length >= 14 ? 1 : 0) + (variety >= 3 ? 1 : 0)) as 2 | 3 | 4;
}

const LEVELS = [
  null,
  { label: 'Too short', bar: 'bg-destructive', text: 'text-destructive' },
  { label: 'Okay', bar: 'bg-warning', text: 'text-warning' },
  { label: 'Good', bar: 'bg-success', text: 'text-success' },
  { label: 'Strong', bar: 'bg-success', text: 'text-success' },
] as const;

/** A password field with a show/hide toggle and, with `showStrength`, a strength meter. */
export function PasswordInput({
  showStrength,
  onChange,
  ...props
}: Omit<ComponentProps<typeof Input>, 'type'> & { showStrength?: boolean }) {
  const [visible, setVisible] = useState(false);
  const [value, setValue] = useState(String(props.defaultValue ?? props.value ?? ''));
  const strength = strengthOf(value);
  const level = LEVELS[strength];

  return (
    <div className="grid gap-2">
      <div className="relative">
        <Input
          {...props}
          type={visible ? 'text' : 'password'}
          className="pr-11"
          onChange={(e) => {
            setValue(e.target.value);
            onChange?.(e);
          }}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
          className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-xl text-muted-foreground transition-colors hover:text-foreground focus-visible:text-foreground focus-visible:outline-none"
        >
          {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
      {showStrength && (
        <div className="flex items-center gap-3" aria-live="polite">
          <div className="grid flex-1 grid-cols-4 gap-1" aria-hidden="true">
            {[1, 2, 3, 4].map((step) => (
              <span
                key={step}
                className={cn(
                  'h-1 rounded-full bg-muted transition-colors duration-300',
                  level && step <= strength && level.bar,
                )}
              />
            ))}
          </div>
          <span className={cn('w-16 text-right text-xs font-medium', level?.text)}>
            {level?.label ?? ''}
          </span>
        </div>
      )}
    </div>
  );
}
