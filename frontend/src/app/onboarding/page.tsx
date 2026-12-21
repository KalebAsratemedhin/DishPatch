import type { Metadata } from 'next';
import { Suspense } from 'react';
import { FullPageSpinner } from '@dishpatch/ui/components/full-page-status';
import { OnboardingWizard } from '@/components/onboarding/onboarding-wizard';

export const metadata: Metadata = { title: 'Set up your business' };

export default function OnboardingPage() {
  return (
    <Suspense fallback={<FullPageSpinner />}>
      <OnboardingWizard />
    </Suspense>
  );
}
