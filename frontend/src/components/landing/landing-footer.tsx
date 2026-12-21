import Link from 'next/link';
import { Logo } from './logo';

const columns = [
  {
    title: 'Product',
    links: [
      { label: 'How it works', href: '#journey' },
      { label: 'Features', href: '#features' },
      { label: 'Pricing', href: '#pricing' },
    ],
  },
  {
    title: 'Get started',
    links: [
      { label: 'Sign in', href: '/sign-in' },
      { label: 'Merchant dashboard', href: '/dashboard' },
      { label: 'Deliver with Dishpatch', href: '/sign-up?next=/courier/apply' },
      { label: 'System status', href: '/status' },
    ],
  },
];

export function LandingFooter() {
  return (
    <footer className="bg-espresso text-cream/70">
      <div className="mx-auto flex max-w-6xl flex-col gap-10 px-5 py-14 md:flex-row md:justify-between">
        <div className="max-w-xs">
          <Logo className="text-cream" />
          <p className="mt-4 leading-relaxed">From kitchen to doorstep, handled.</p>
        </div>
        <div className="flex gap-16">
          {columns.map((column) => (
            <div key={column.title}>
              <p className="font-semibold text-cream">{column.title}</p>
              <ul className="mt-4 space-y-2">
                {column.links.map((link) => (
                  <li key={link.label}>
                    <Link href={link.href} className="transition-colors hover:text-saffron">
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
      <div className="border-t border-cream/10 py-6 text-center text-sm">© Dishpatch</div>
    </footer>
  );
}
