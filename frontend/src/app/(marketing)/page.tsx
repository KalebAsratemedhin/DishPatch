import type { Metadata } from 'next';
import { Audiences } from '@/components/landing/audiences';
import { Features } from '@/components/landing/features';
import { FinalCta } from '@/components/landing/final-cta';
import { Hero } from '@/components/landing/hero';
import { OrderJourney } from '@/components/landing/journey/order-journey';
import { LandingFooter } from '@/components/landing/landing-footer';
import { LandingNav } from '@/components/landing/landing-nav';
import { Pricing } from '@/components/landing/pricing';

export const metadata: Metadata = {
  title: { absolute: 'Dishpatch · Delivery for restaurants and cafés' },
  description:
    'Orders from every channel, a managed courier fleet and live tracking in one platform. From kitchen to doorstep, handled.',
};

export default function LandingPage() {
  return (
    <>
      <LandingNav />
      <main className="flex-1">
        <Hero />
        <OrderJourney />
        <Features />
        <Audiences />
        <Pricing />
        <FinalCta />
      </main>
      <LandingFooter />
    </>
  );
}
