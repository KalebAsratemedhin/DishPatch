import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from 'cn';

/**
 * The app's chip: a flat, solid fill with plain text. No dots, rings or effects; the words carry
 * the meaning. `sm` is for tiny tags (Optional, Today, You).
 */
const badgeVariants = cva(
  'inline-flex w-fit shrink-0 items-center justify-center gap-1 font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&>svg]:pointer-events-none [&>svg]:size-3.5!',
  {
    variants: {
      variant: {
        neutral: 'bg-muted text-foreground/70',
        primary: 'bg-primary/12 text-primary',
        success: 'bg-success/14 text-success',
        warning: 'bg-warning/16 text-warning',
        destructive: 'bg-destructive/12 text-destructive',
        outline: 'border border-border text-foreground/75 [a]:hover:bg-muted',
        // Aliases kept for existing call sites.
        default: 'bg-primary/12 text-primary',
        secondary: 'bg-muted text-foreground/70',
      },
      size: {
        default: 'h-6 rounded-md px-2 text-xs',
        sm: 'h-5 rounded px-1.5 text-[0.68rem]',
        lg: 'h-7 rounded-md px-2.5 text-[0.8rem]',
      },
    },
    defaultVariants: {
      variant: 'neutral',
      size: 'default',
    },
  },
);

function Badge({
  className,
  variant = 'neutral',
  size = 'default',
  render,
  ...props
}: useRender.ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return useRender({
    defaultTagName: 'span',
    props: mergeProps<'span'>(
      { className: cn(badgeVariants({ variant, size }), className) },
      props,
    ),
    render,
    state: {
      slot: 'badge',
      variant,
    },
  });
}

export { Badge, badgeVariants };
