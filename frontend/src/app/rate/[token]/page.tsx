import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Logo } from '@/components/landing/logo';
import { RateOrder } from '@/components/rating/rate-order';

export const metadata: Metadata = {
  title: 'Rate your order',
  // The address holds the token: keep it out of search engines and other sites' logs.
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

async function Rating({ params }: { params: PageProps<'/rate/[token]'>['params'] }) {
  const { token } = await params;
  return <RateOrder token={token} />;
}

/** Where the link in the "delivered" email leads (no login). */
export default function RatePage({ params }: PageProps<'/rate/[token]'>) {
  return (
    <main className="mx-auto w-full max-w-xl flex-1 px-4 py-8">
      <Logo className="mb-8" />
      <Suspense fallback={<FullPageSpinner label="Finding your order" />}>
        <Rating params={params} />
      </Suspense>
    </main>
  );
}
