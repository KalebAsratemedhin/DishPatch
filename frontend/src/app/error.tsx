'use client';

import { Button } from '@dishpatch/ui/components/button';

export default function ErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-4 px-4 text-center">
      <h1 className="text-2xl font-semibold">Something went wrong</h1>
      <p className="text-muted-foreground">
        {error.digest ? `Reference: ${error.digest}` : 'Please try again.'}
      </p>
      <Button onClick={reset}>Try again</Button>
    </main>
  );
}
