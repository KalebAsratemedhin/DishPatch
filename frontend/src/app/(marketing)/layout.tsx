import { Fraunces } from 'next/font/google';
import { LandingMotion } from '@/components/landing/landing-motion';

const fraunces = Fraunces({
  variable: '--font-fraunces',
  subsets: ['latin'],
  axes: ['SOFT', 'opsz'],
});

/** Public marketing pages: always the warm light palette, independent of the app theme. */
export default function MarketingLayout({ children }: LayoutProps<'/'>) {
  return (
    <div
      className={`${fraunces.variable} flex flex-1 flex-col bg-cream text-espresso selection:bg-tomato selection:text-white`}
    >
      <LandingMotion>{children}</LandingMotion>
    </div>
  );
}
