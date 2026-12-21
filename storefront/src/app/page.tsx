import { Bike, ChefHat, Search, Star } from 'lucide-react';
import Link from 'next/link';
import { Featured } from '@/components/featured';
import { HeroArt } from '@/components/hero-art';
import { HomeAccount } from '@/components/home-account';
import { HomeSearch } from '@/components/home-search';

const CRAVINGS = ['Pizza', 'Burgers', 'Sushi', 'Curry', 'Noodles', 'Salad', 'Tacos', 'Dessert'];

const STEPS = [
  {
    icon: Search,
    title: 'Find a place',
    body: 'Search by dish, restaurant or street, or see what’s open near you.',
  },
  {
    icon: ChefHat,
    title: 'Order from the real menu',
    body: 'Today’s prices and dishes, straight from the kitchen. Sold-out dishes are marked.',
  },
  {
    icon: Bike,
    title: 'Collect it or have it delivered',
    body: 'Your order lands on the kitchen’s screen the moment you place it. Follow it live.',
  },
  {
    icon: Star,
    title: 'Rate what you ate',
    body: 'Tell other people what’s good, and the kitchen what to keep doing.',
  },
];

/** The storefront's home: search first, then places to try, then how it works. */
export default function Home() {
  return (
    <>
      <section className="relative overflow-hidden bg-espresso text-cream">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_1px_1px,rgb(255_247_236/0.07)_1px,transparent_0)] bg-[size:22px_22px]"
        />
        <div className="relative mx-auto grid w-full max-w-6xl items-center gap-6 px-5 pt-12 pb-14 sm:px-8 sm:pt-16 lg:grid-cols-[1.25fr_1fr] lg:pb-20">
          <div>
            <h1 className="mt-5 max-w-2xl font-heading text-4xl leading-[1.04] font-semibold text-balance sm:text-6xl">
              Order straight from the restaurants you love.
            </h1>
            <p className="mt-5 max-w-xl text-lg text-cream/75">
              Pickup or delivery from local kitchens, with their own menu and their own prices.
            </p>
            <div className="mt-8 max-w-2xl">
              <HomeSearch />
            </div>
            <ul className="mt-5 flex flex-wrap gap-2" aria-label="Popular searches">
              {CRAVINGS.map((craving) => (
                <li key={craving}>
                  <Link
                    href={`/discover?q=${encodeURIComponent(craving)}`}
                    className="inline-flex h-8 items-center rounded-full bg-cream/8 px-3.5 text-sm text-cream/80 ring-1 ring-cream/10 transition-colors hover:bg-cream/15 hover:text-cream"
                  >
                    {craving}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          <HeroArt className="mx-auto hidden w-full max-w-md lg:block" />
        </div>
      </section>

      <section className="mx-auto w-full max-w-6xl px-5 py-14 sm:px-8">
        <div className="mb-6 flex items-end justify-between gap-4">
          <div>
            <h2 className="font-heading text-3xl font-semibold">Places to try</h2>
            <p className="mt-1 text-muted-foreground">Open now first, then the rest.</p>
          </div>
        </div>
        <Featured />
      </section>

      <section className="border-y bg-card">
        <div className="mx-auto w-full max-w-6xl px-5 py-14 sm:px-8">
          <h2 className="font-heading text-3xl font-semibold">How it works</h2>
          <ol className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((step, i) => (
              <li
                key={step.title}
                className="relative grid content-start gap-3 rounded-2xl bg-background p-5"
              >
                <span
                  aria-hidden
                  className="absolute top-4 right-5 font-heading text-4xl font-semibold text-foreground/8"
                >
                  {i + 1}
                </span>
                <span className="flex size-11 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                  <step.icon className="size-5" />
                </span>
                <h3 className="font-heading text-lg font-semibold">{step.title}</h3>
                <p className="text-sm text-muted-foreground">{step.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="mx-auto w-full max-w-6xl px-5 py-14 sm:px-8">
        <div className="flex flex-col items-start gap-6 rounded-[2rem] bg-[linear-gradient(120deg,var(--color-cream-deep),var(--color-cream))] p-8 ring-1 ring-espresso/5 sm:p-10 md:flex-row md:items-center md:justify-between">
          <div className="max-w-xl">
            <h2 className="font-heading text-3xl font-semibold text-espresso">
              Order faster next time
            </h2>
            <p className="mt-2 text-espresso-soft">
              Save your addresses, follow every order from the kitchen to your door, and rate what
              you ate. You can always order as a guest too.
            </p>
          </div>
          <HomeAccount />
        </div>
      </section>
    </>
  );
}
