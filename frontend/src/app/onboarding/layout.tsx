import { LandingMotion } from '@/components/landing/landing-motion';

/** Onboarding follows sign-up, so it keeps the brand look of the sign-in pages. */
export default function OnboardingLayout({ children }: LayoutProps<'/onboarding'>) {
  return (
    <div className="light-island brand-theme flex min-h-svh flex-col bg-cream selection:bg-primary selection:text-primary-foreground">
      <LandingMotion>{children}</LandingMotion>
    </div>
  );
}
