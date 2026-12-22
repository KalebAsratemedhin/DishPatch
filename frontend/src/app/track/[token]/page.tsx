import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Logo } from '@/components/landing/logo';
import { TrackDelivery } from '@/components/tracking/track-delivery';

export const metadata: Metadata = {
  title: 'Track your delivery',
  // The address holds the token: keep it out of search engines and other sites' logs. (The origin
  // alone is still sent: OpenStreetMap's tile servers require a referrer.)
  robots: { index: false, follow: false },
  referrer: 'strict-origin',
};

async function Tracking({ params }: { params: PageProps<'/track/[token]'>['params'] }) {
  const { token } = await params;
  return <TrackDelivery token={token} />;
}

/** Public customer tracking page (no login). */
export default function TrackPage({ params }: PageProps<'/track/[token]'>) {
  return (
    <main className="mx-auto w-full max-w-xl flex-1 px-4 py-8">
      <Logo className="mb-8" />
      <Suspense fallback={<FullPageSpinner label="Finding your delivery" />}>
        <Tracking params={params} />
      </Suspense>
    </main>
  );
}
