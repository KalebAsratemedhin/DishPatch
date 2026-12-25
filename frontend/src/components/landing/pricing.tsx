import Link from 'next/link';
import { Reveal } from './reveal';

const INCLUDED = [
  'Order board for every channel',
  'Managed couriers, scheduled to your demand',
  'Live tracking and customer updates',
  'Menu, availability and branch controls',
  'Analytics and itemised monthly invoices',
];

export function Pricing() {
  return (
    <section id="pricing" className="scroll-mt-24 py-24 md:py-32">
      <div className="mx-auto max-w-6xl px-5">
        <Reveal>
          <div className="grid overflow-hidden rounded-[2.5rem] bg-espresso text-cream md:grid-cols-2">
            <div className="p-10 md:p-14">
              <h2 className="font-display text-4xl font-semibold tracking-tight md:text-5xl">
                One simple monthly plan
              </h2>
              <p className="mt-5 max-w-md text-lg leading-relaxed text-cream/70">
                Your plan is all we bill you for. Customers pay for delivery by distance when they
                order online, and the price of the food goes straight to your own Stripe account.
              </p>
              <Link
                href="/sign-in"
                className="mt-10 inline-flex rounded-full bg-cream px-6 py-3 font-semibold text-espresso transition-colors hover:bg-saffron"
              >
                Talk to us
              </Link>
            </div>
            <ul className="border-t border-cream/10 p-10 md:border-t-0 md:border-l md:p-14">
              {INCLUDED.map((item) => (
                <li
                  key={item}
                  className="border-b border-cream/10 py-4 text-lg text-cream/90 first:pt-0 last:border-0"
                >
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
