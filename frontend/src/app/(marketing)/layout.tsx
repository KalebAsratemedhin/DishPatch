import { LandingMotion } from '@/components/landing/landing-motion';

/** Public marketing pages: always the warm light palette, independent of the app theme. */
export default function MarketingLayout({ children }: LayoutProps<'/'>) {
  return (
    <div className="flex flex-1 flex-col bg-cream text-espresso selection:bg-tomato selection:text-white">
      <LandingMotion>{children}</LandingMotion>
    </div>
  );
}
