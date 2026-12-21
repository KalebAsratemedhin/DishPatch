'use client';

import { Check } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import { useEffect, useState } from 'react';
import { LottieSvg } from '@/components/landing/lottie-svg';
import { cn } from '@dishpatch/ui/lib/utils';

const ENTER =
  'animate-in fade-in slide-in-from-bottom-4 fill-mode-both duration-700 ease-out motion-reduce:animate-none';

/** An example order moving through Dishpatch (illustration, like the landing page's #2841). */
const STEPS = [
  { label: 'Order in from your website', time: '18:31' },
  { label: 'Accepted by the kitchen', time: '18:32' },
  { label: 'Sam booked for pickup', time: '18:38' },
  { label: 'Picked up, on the way', time: '18:42' },
  { label: 'Delivered, still hot', time: '18:51' },
];

function OrderTicket() {
  const reduceMotion = useReducedMotion();
  const [done, setDone] = useState(reduceMotion ? STEPS.length : 1);

  // Ticks through the steps, then starts the next order.
  useEffect(() => {
    if (reduceMotion) return;
    const timer = setInterval(() => setDone((d) => (d >= STEPS.length + 1 ? 1 : d + 1)), 1400);
    return () => clearInterval(timer);
  }, [reduceMotion]);

  return (
    <div
      className={cn(
        ENTER,
        '[animation-delay:300ms]',
        'relative w-full -rotate-[2.5deg] max-w-[19rem] rounded-2xl bg-cream p-5 text-espresso shadow-[0_30px_60px_-20px_rgba(0,0,0,0.55)]',
      )}
    >
      {/* Perforated top edge of the ticket */}
      <div
        aria-hidden="true"
        className="absolute inset-x-4 -top-1.5 h-3 bg-[radial-gradient(circle,var(--color-espresso)_3px,transparent_3.5px)] bg-[length:14px_12px] bg-repeat-x"
      />
      <div className="flex items-baseline justify-between border-b border-dashed border-espresso/20 pb-3">
        <span className="font-display text-2xl font-semibold">#2841</span>
        <span className="font-mono text-xs text-espresso-soft">DELIVERY · 2.1 km</span>
      </div>
      <ul className="space-y-1 border-b border-dashed border-espresso/20 py-3 font-mono text-sm">
        <li className="flex justify-between">
          <span>2× Margherita</span>
          <span className="text-espresso-soft">wood-fired</span>
        </li>
        <li className="flex justify-between">
          <span>1× Tiramisu</span>
          <span className="text-espresso-soft">to go</span>
        </li>
      </ul>
      <ol className="space-y-2 pt-3">
        {STEPS.map((step, i) => {
          const complete = i < done;
          return (
            <li key={step.label} className="flex items-center gap-2.5 text-sm">
              <span
                className={cn(
                  'flex size-5 shrink-0 items-center justify-center rounded-full border transition-colors duration-500',
                  complete
                    ? 'border-basil bg-basil text-white'
                    : 'border-espresso/20 text-transparent',
                )}
              >
                <Check className="size-3" strokeWidth={3} />
              </span>
              <span
                className={cn(
                  'flex-1 transition-colors duration-500',
                  complete ? 'text-espresso' : 'text-espresso/40',
                )}
              >
                {step.label}
              </span>
              <span
                className={cn(
                  'font-mono text-xs transition-opacity duration-500',
                  complete ? 'opacity-70' : 'opacity-0',
                )}
              >
                {step.time}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** The brand panel beside the sign-in forms (large screens only). */
export function AuthShowcase() {
  return (
    <aside
      aria-hidden="true"
      className="relative m-3 hidden w-[46%] max-w-[44rem] shrink-0 flex-col overflow-hidden rounded-[2rem] bg-espresso text-cream [--primary:var(--sidebar-primary)] lg:flex"
    >
      {/* Warm glow, as if from the oven */}
      <div className="pointer-events-none absolute -top-32 -right-24 size-[28rem] rounded-full bg-primary/30 blur-[110px]" />
      <div className="pointer-events-none absolute bottom-10 -left-24 size-80 rounded-full bg-sidebar-primary/10 blur-[100px]" />

      <div className="relative flex flex-1 flex-col justify-between gap-10 px-12 pt-16 pb-32 xl:px-16">
        <h2
          className={`${ENTER} font-display text-5xl leading-[1.05] font-semibold tracking-tight xl:text-6xl`}
        >
          Your kitchen cooks.
          <br />
          <span className="text-sidebar-primary italic">We</span> handle the rest.
        </h2>

        <div className="flex justify-center">
          <OrderTicket />
        </div>

        <p className={`${ENTER} max-w-sm text-cream/70 [animation-delay:600ms]`}>
          Every order on one board, our couriers on the road, and a pickup timed to the minute your
          food is ready.
        </p>
      </div>

      {/* The road, with a courier riding along it */}
      <div className="absolute inset-x-0 bottom-0 h-24">
        <div className="absolute inset-x-0 bottom-0 h-9 bg-black/25" />
        <div className="absolute inset-x-0 bottom-4 border-t-2 border-dashed border-cream/20" />
        <div className="absolute bottom-6 left-0 motion-safe:animate-ride motion-reduce:left-1/3">
          <LottieSvg src="/lottie/scooter.json" className="-mb-7 w-40" />
        </div>
      </div>
    </aside>
  );
}
