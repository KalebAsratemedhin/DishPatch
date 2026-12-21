import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Placeholder } from '@/components/placeholder';
import { Skeleton } from '@dishpatch/ui/components/skeleton';

export const metadata: Metadata = { title: 'Track your delivery' };

async function Tracking({ params }: { params: PageProps<'/track/[token]'>['params'] }) {
  const { token } = await params;
  return (
    <>
      <p className="mb-4 font-mono text-xs text-muted-foreground">Tracking link {token}</p>
      <Placeholder title="Live delivery map" phase="Phase 6 (live tracking)" />
    </>
  );
}

/** Public customer tracking page (no login). */
export default function TrackPage({ params }: PageProps<'/track/[token]'>) {
  return (
    <main className="mx-auto w-full max-w-xl flex-1 px-4 py-10">
      <h1 className="mb-6 text-2xl font-semibold">Your delivery</h1>
      <Suspense fallback={<Skeleton className="h-40 w-full" />}>
        <Tracking params={params} />
      </Suspense>
    </main>
  );
}
