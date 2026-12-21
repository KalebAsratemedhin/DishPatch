import type { ReactNode } from 'react';
import { buttonVariants } from '@dishpatch/ui/components/button';

/** A sign-in page's heading, form and footer line, in the brand style. */
export function AuthCard({
  title,
  description,
  children,
  footer,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    // A CSS entrance, so the form shows even before (or without) JavaScript.
    <div className="animate-in fade-in slide-in-from-bottom-4 fill-mode-both duration-700 ease-out motion-reduce:animate-none">
      <h1 className="font-display text-[2.25rem] leading-[1.1] font-semibold tracking-tight text-balance text-espresso">
        {title}
      </h1>
      {description && (
        <p className="mt-3 leading-relaxed text-pretty text-espresso-soft">{description}</p>
      )}
      <div className="mt-8">{children}</div>
      {footer && <p className="mt-8 text-sm text-espresso-soft">{footer}</p>}
    </div>
  );
}

/** Links in the auth pages' running text. */
export const authLinkClass =
  'font-semibold text-primary underline decoration-primary/30 decoration-2 underline-offset-4 transition-colors hover:text-primary-hover hover:decoration-primary-hover';

/** A link styled as the pages' large, full-width button. */
export const authButtonClass = (variant: 'default' | 'outline' = 'default') =>
  buttonVariants({ variant, size: 'lg', className: 'w-full' });
