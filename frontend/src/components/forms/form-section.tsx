'use client';

import { Check, Loader2 } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { Button } from '@dishpatch/ui/components/button';
import { Card } from '@dishpatch/ui/components/card';
import { cn } from '@dishpatch/ui/lib/utils';

/**
 * A card that groups related fields, with an optional title and a footer for its actions.
 * Overflow stays visible so dropdowns (e.g. address search) aren't clipped.
 */
export function FormCard({
  title,
  description,
  footer,
  className,
  bodyClassName,
  children,
}: {
  title?: string;
  description?: ReactNode;
  footer?: ReactNode;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
}) {
  return (
    <Card className={cn('gap-0 overflow-visible py-0', className)}>
      {title && (
        <div className="px-6 pt-6">
          <h2 className="text-lg font-semibold">{title}</h2>
          {description && (
            <p className="mt-1 text-sm text-pretty text-muted-foreground">{description}</p>
          )}
        </div>
      )}
      <div className={cn('grid gap-5 p-6', bodyClassName)}>{children}</div>
      {footer && (
        <div className="flex flex-wrap items-center justify-end gap-3 rounded-b-[1.25rem] border-t bg-muted/40 px-6 py-3.5">
          {footer}
        </div>
      )}
    </Card>
  );
}

/** A settings section: title and explanation beside (on wide screens) a card of fields. */
export function FormSection({
  title,
  description,
  footer,
  className,
  children,
}: {
  title: string;
  description?: ReactNode;
  footer?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={cn('grid gap-4 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] md:gap-10', className)}
    >
      <div className="md:pt-6">
        <h2 className="text-lg font-semibold">{title}</h2>
        {description && (
          <p className="mt-1 text-sm text-pretty text-muted-foreground">{description}</p>
        )}
      </div>
      <FormCard footer={footer}>{children}</FormCard>
    </section>
  );
}

/** `[saved, flash]`: `saved` is true for a moment after `flash()`, for a "Saved" confirmation. */
export function useSavedFlash(duration = 2200): [boolean, () => void] {
  const [saved, setSaved] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const flash = useCallback(() => {
    setSaved(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setSaved(false), duration);
  }, [duration]);
  return [saved, flash];
}

/** A submit button that shows a spinner while saving and a check once saved. */
export function SubmitButton({
  pending,
  saved,
  pendingLabel = 'Saving…',
  savedLabel = 'Saved',
  children,
  disabled,
  ...props
}: ComponentProps<typeof Button> & {
  pending?: boolean;
  saved?: boolean;
  pendingLabel?: string;
  savedLabel?: string;
}) {
  return (
    <Button type="submit" disabled={pending || disabled} aria-live="polite" {...props}>
      {pending ? (
        <>
          <Loader2 className="animate-spin" aria-hidden="true" /> {pendingLabel}
        </>
      ) : saved ? (
        <span className="inline-flex items-center gap-1.5 animate-in duration-200 zoom-in-95 fade-in">
          <Check aria-hidden="true" /> {savedLabel}
        </span>
      ) : (
        children
      )}
    </Button>
  );
}

/**
 * The actions at the end of a long form. With `dirty` (editing saved data), it stays pinned to the
 * bottom-right as a compact panel while there are unsaved changes; otherwise it sits inline.
 */
export function SaveBar({
  dirty,
  note,
  children,
}: {
  dirty?: boolean;
  note?: ReactNode;
  children: ReactNode;
}) {
  if (dirty) {
    return (
      <div className="pointer-events-none sticky bottom-4 z-30 flex justify-end">
        <div className="pointer-events-auto flex items-center gap-3 rounded-2xl border bg-card py-1.5 pr-1.5 pl-4 shadow-[0_8px_24px_-12px_rgb(43_27_20/0.3)]">
          <p className="flex items-center gap-2 text-xs font-medium whitespace-nowrap text-muted-foreground">
            {note ?? 'Unsaved changes'}
          </p>
          <div className="flex items-center gap-1.5">{children}</div>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-end gap-3">
      <p className="mr-auto text-sm text-muted-foreground">
        {note ?? (dirty === false ? 'All changes saved.' : null)}
      </p>
      {children}
    </div>
  );
}
