import { Bike, ChefHat, Search } from 'lucide-react';
import { Featured } from '@/components/featured';
import { HomeAccount } from '@/components/home-account';
import { HomeSearch } from '@/components/home-search';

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
    body: 'Your order lands on the kitchen’s screen the moment you place it.',
  },
];

/** The storefront's home: search first, then places to try, then how it works. */
export default function Home() {
  return (
    <>
      <section className="bg-espresso text-cream">
        <div className="mx-auto w-full max-w-6xl px-5 pt-12 pb-16 sm:px-8 sm:pt-20 sm:pb-24">
          <p className="text-sm tracking-[0.2em] text-saffron uppercase">Local kitchens, direct</p>
          <h1 className="mt-3 max-w-3xl font-heading text-4xl leading-[1.05] font-semibold text-balance sm:text-6xl">
            Order straight from the restaurants you love.
          </h1>
          <p className="mt-5 max-w-xl text-lg text-cream/75">
            Pickup or delivery from local kitchens, with their own menu and their own prices.
          </p>
          <div className="mt-9 max-w-3xl">
            <HomeSearch />
          </div>
        </div>
      </section>

      <section className="mx-auto w-full max-w-6xl px-5 py-14 sm:px-8">
        <h2 className="mb-6 font-heading text-3xl font-semibold">Places to try</h2>
        <Featured />
      </section>

      <section className="border-y bg-card">
        <div className="mx-auto grid w-full max-w-6xl gap-8 px-5 py-14 sm:px-8 md:grid-cols-3">
          {STEPS.map((step, i) => (
            <div key={step.title} className="grid content-start gap-3">
              <span className="flex size-11 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <step.icon className="size-5" />
              </span>
              <h3 className="font-heading text-xl font-semibold">
                <span className="mr-2 text-muted-foreground tabular-nums">{i + 1}.</span>
                {step.title}
              </h3>
              <p className="text-muted-foreground">{step.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto flex w-full max-w-6xl flex-col items-start gap-5 px-5 py-14 sm:px-8 md:flex-row md:items-center md:justify-between">
        <div className="max-w-xl">
          <h2 className="font-heading text-3xl font-semibold">Order faster next time</h2>
          <p className="mt-2 text-muted-foreground">
            With an account, checkout fills in your details and you can follow every order from the
            kitchen to your door. You can always order as a guest too.
          </p>
        </div>
        <HomeAccount />
      </section>
    </>
  );
}
