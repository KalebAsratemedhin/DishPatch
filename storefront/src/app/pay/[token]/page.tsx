import type { Metadata } from 'next';
import { PaymentPage } from '@/components/payment-page';

// The address holds the customer's token: not for search engines or other sites.
export const metadata: Metadata = {
  title: 'Your payment',
  robots: { index: false },
  referrer: 'no-referrer',
};

/** Where customers land after the card payment page, paid or not. */
export default async function PayPage({ params, searchParams }: PageProps<'/pay/[token]'>) {
  const { token } = await params;
  const { cancelled } = await searchParams;
  return <PaymentPage token={token} cancelled={cancelled !== undefined} />;
}
