import Link from 'next/link';
import { AuthShowcase } from '@/components/auth/auth-showcase';
import { LandingMotion } from '@/components/landing/landing-motion';
import { Logo } from '@/components/landing/logo';

/** Sign-in, sign-up, password and invitation pages: the landing page's look, always light. */
export default function AuthLayout({ children }: LayoutProps<'/'>) {
  return (
    <div className="light-island brand-theme flex min-h-svh flex-1 bg-cream selection:bg-primary selection:text-primary-foreground">
      <LandingMotion>
        <div className="flex min-w-0 flex-1 flex-col px-6 py-6 sm:px-10 lg:px-14">
          <header>
            <Link href="/" aria-label="Dishpatch home" className="inline-block">
              <Logo tone="theme" />
            </Link>
          </header>
          <main className="flex flex-1 items-center justify-center py-12">
            <div className="w-full max-w-[25rem]">{children}</div>
          </main>
          <footer className="text-xs text-espresso-soft/80">
            © Dishpatch · From kitchen to doorstep, handled.
          </footer>
        </div>
        <AuthShowcase />
      </LandingMotion>
    </div>
  );
}
