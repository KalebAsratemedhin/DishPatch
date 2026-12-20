import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { Reveal } from './reveal';
import { LottieSvg } from './lottie-svg';

export function FinalCta() {
  return (
    <section className="relative overflow-hidden bg-tomato pt-24 pb-40 text-white md:pt-28">
      <Reveal className="relative mx-auto max-w-3xl px-5 text-center">
        <h2 className="font-display text-4xl font-semibold tracking-tight md:text-6xl">
          Hungry customers are waiting.
        </h2>
        <p className="mx-auto mt-5 max-w-xl text-lg text-white/85">
          Switch on delivery this week. We&apos;ll bring the couriers.
        </p>
        <Link
          href="/sign-in"
          className="group mt-10 inline-flex items-center gap-2 rounded-full bg-espresso px-8 py-4 font-semibold text-cream transition-colors hover:bg-black"
        >
          Get started
          <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
        </Link>
      </Reveal>

      {/* The road, with a courier riding along it */}
      <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-24">
        <div className="absolute inset-x-0 bottom-0 h-9 bg-tomato-deep" />
        <div className="absolute inset-x-0 bottom-4 border-t-2 border-dashed border-white/30" />
        <div className="absolute bottom-6 left-0 motion-safe:animate-ride motion-reduce:left-1/2">
          <LottieSvg src="/lottie/scooter.json" className="-mb-7 w-44" />
        </div>
      </div>
    </section>
  );
}
