import { CircleAlert, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';

/** A small "Optional" tag for labels, instead of "(optional)" in the text. */
export function OptionalTag() {
  return <Badge size="sm">Optional</Badge>;
}

/** A field's validation message, with an icon, easing in when it appears. */
export function FieldError({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p
      id={id}
      className="flex items-start gap-1.5 text-sm text-destructive animate-in duration-200 fade-in slide-in-from-top-1"
    >
      <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

/** A labelled form control with its hint and validation message. */
export function Field({
  id,
  label,
  error,
  hint,
  aside,
  optional,
  icon: Icon,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: ReactNode;
  /** Beside the label, e.g. a "Forgot password?" link. */
  aside?: ReactNode;
  /** Shows an "Optional" tag beside the label. */
  optional?: boolean;
  /** Shown inside the start of an `Input` or `Select`. */
  icon?: LucideIcon;
  children: ReactNode;
}) {
  const label_ = (
    <Label htmlFor={id}>
      {label}
      {optional && <OptionalTag />}
    </Label>
  );
  return (
    <div className="grid gap-2">
      {aside ? (
        <div className="flex items-baseline justify-between gap-2">
          {label_}
          {aside}
        </div>
      ) : (
        label_
      )}
      {Icon ? (
        <div className="group/field relative [&_[data-slot=input]]:pl-10 [&_[data-slot=select-trigger]]:pl-10">
          {children}
          <Icon
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground transition-colors group-focus-within/field:text-primary"
          />
        </div>
      ) : (
        children
      )}
      {error ? (
        <FieldError id={`${id}-error`}>{error}</FieldError>
      ) : hint ? (
        <p className="text-sm text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

/** Props that link an input to its Field's error. */
export const invalid = (id: string, error?: string) =>
  error ? { 'aria-invalid': true, 'aria-describedby': `${id}-error` } : {};

/** A form-level error (e.g. from the server), above the fields. */
export function FormError({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="flex items-start gap-2.5 rounded-xl border border-destructive/20 bg-destructive/8 px-3.5 py-3 text-sm text-destructive animate-in duration-200 fade-in slide-in-from-top-1"
    >
      <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <p>{message}</p>
    </div>
  );
}
