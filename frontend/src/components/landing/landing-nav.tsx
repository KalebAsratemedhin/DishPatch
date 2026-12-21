'use client';

import { ArrowRight } from 'lucide-react';
import { motion, useMotionValueEvent, useScroll } from 'motion/react';
import Link from 'next/link';
import { useState } from 'react';
import { useSession } from '@/hooks/use-session';
import { homePathFor } from '@/lib/roles';
import { cn } from '@dishpatch/ui/lib/utils';
import { Logo } from './logo';

const links = [
  { href: '#journey', label: 'How it works' },
  { href: '#features', label: 'What you get' },
  { href: '#who', label: "Who it's for" },
  { href: '#pricing', label: 'Pricing' },
];

export function LandingNav() {
  const { scrollY } = useScroll();
  const [scrolled, setScrolled] = useState(false);
  useMotionValueEvent(scrollY, 'change', (y) => setScrolled(y > 24));

  return (
    <motion.header
      initial={{ y: -40, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
      className="fixed inset-x-0 top-0 z-50 px-4 pt-3"
    >
      <nav
        className={cn(
          'mx-auto flex max-w-6xl items-center justify-between rounded-full px-4 py-2.5 transition-all duration-300 md:px-6',
          scrolled
            ? 'bg-cream/80 shadow-[0_8px_30px_-12px_rgba(43,27,20,0.25)] ring-1 ring-espresso/5 backdrop-blur-md'
            : 'bg-transparent',
        )}
      >
        <Link href="/" aria-label="Dishpatch home">
          <Logo />
        </Link>
        <ul className="hidden items-center gap-1 md:flex">
          {links.map((link) => (
            <li key={link.href}>
              <a
                href={link.href}
                className="rounded-full px-4 py-2 text-sm text-espresso-soft transition-colors hover:bg-espresso/5 hover:text-espresso"
              >
                {link.label}
              </a>
            </li>
          ))}
        </ul>
        <NavActions />
      </nav>
    </motion.header>
  );
}

const primaryCta =
  'group inline-flex items-center gap-1.5 rounded-full bg-espresso px-4 py-2 text-sm font-medium text-cream transition-colors hover:bg-tomato';

/** Sign in / get started, or, for a returning signed-in user, their account and a way back in. */
function NavActions() {
  const { status, user } = useSession({ onlyIfHinted: true });

  if (status === 'loading') {
    return <div aria-hidden="true" className="h-9 w-40 animate-pulse rounded-full bg-espresso/5" />;
  }

  if (status === 'authenticated' && user) {
    const initials = user.name
      .split(/\s+/)
      .map((part) => part[0])
      .slice(0, 2)
      .join('')
      .toUpperCase();
    return (
      <Link
        href={homePathFor(user)}
        title="Open your dashboard"
        aria-label={`${user.name}: open your dashboard`}
        className="group flex items-center gap-2 rounded-full py-1 pr-1 pl-1 text-sm transition-colors hover:bg-espresso/5 sm:pr-4"
      >
        <span
          aria-hidden="true"
          className="flex size-8 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground ring-2 ring-transparent transition-shadow group-hover:ring-primary/25"
        >
          {initials}
        </span>
        <span className="hidden max-w-36 truncate font-medium text-espresso sm:block">
          {user.name}
        </span>
      </Link>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <Link
        href="/sign-in"
        className="hidden rounded-full px-4 py-2 text-sm font-medium text-espresso hover:bg-espresso/5 sm:block"
      >
        Sign in
      </Link>
      <Link href="/sign-up" className={primaryCta}>
        Get started
        <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
      </Link>
    </div>
  );
}
