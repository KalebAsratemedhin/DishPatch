import * as React from 'react';
import { cn } from 'cn';
import { controlSurface } from './control';

function Textarea({ className, ...props }: React.ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        controlSurface,
        'flex field-sizing-content min-h-24 w-full rounded-xl px-3.5 py-2.5 text-[0.95rem]',
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
