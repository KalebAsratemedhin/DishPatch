'use client';

import { AnimatePresence, motion, useInView, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@dishpatch/ui/lib/utils';

const EASE = [0.22, 1, 0.36, 1] as const;

/** Steam off a cup, and a delivery route drawing itself out to a customer. */
function CafeArt() {
  return (
    <svg viewBox="0 0 220 140" className="h-full w-full" aria-hidden="true">
      {[86, 100, 114].map((x, i) => (
        <motion.path
          key={x}
          d={`M${x} 52c-6-7 6-13 0-20s6-13 0-20`}
          fill="none"
          stroke="currentColor"
          strokeWidth="4"
          strokeLinecap="round"
          className="text-espresso/30"
          animate={{ opacity: [0, 1, 0], y: [6, -6] }}
          transition={{ duration: 2.4, repeat: Infinity, delay: i * 0.6, ease: 'easeOut' }}
        />
      ))}
      <path d="M70 62h60l-6 46a8 8 0 0 1-8 7H84a8 8 0 0 1-8-7Z" className="fill-cream" />
      <path
        d="M130 72h6a10 10 0 0 1 0 20h-9"
        fill="none"
        strokeWidth="6"
        className="stroke-cream"
      />
      <rect x="62" y="115" width="76" height="7" rx="3.5" className="fill-espresso/20" />
      <motion.path
        d="M150 110c20 0 22-28 40-28s10-30 22-40"
        fill="none"
        strokeWidth="3"
        strokeDasharray="5 6"
        strokeLinecap="round"
        className="stroke-espresso/50"
        animate={{ pathLength: [0, 1, 1], opacity: [1, 1, 0] }}
        transition={{ duration: 3.2, repeat: Infinity, times: [0, 0.7, 1] }}
      />
      <circle cx="212" cy="40" r="6" className="fill-tomato" />
    </svg>
  );
}

const BRANCHES: Array<[number, number]> = [
  [30, 100],
  [78, 52],
  [124, 92],
  [168, 40],
  [196, 104],
];

/** Branch pins on a map lighting up in turn: every site on the same playbook. */
function ChainArt() {
  return (
    <svg viewBox="0 0 220 140" className="h-full w-full" aria-hidden="true">
      <path
        d={`M${BRANCHES.map(([x, y]) => `${x} ${y}`).join(' L')}`}
        fill="none"
        strokeWidth="2.5"
        strokeDasharray="4 6"
        className="stroke-white/50"
      />
      {BRANCHES.map(([x, y], i) => (
        <g key={x} transform={`translate(${x} ${y})`}>
          <motion.circle
            r="16"
            className="fill-white"
            animate={{ scale: [0.4, 1.6], opacity: [0.5, 0] }}
            transition={{ duration: 1.8, repeat: Infinity, delay: i * 0.36, ease: 'easeOut' }}
          />
          <circle r="9" className="fill-white" />
          <motion.circle
            r="4.5"
            className="fill-tomato-deep"
            animate={{ scale: [1, 1.5, 1] }}
            transition={{ duration: 1.8, repeat: Infinity, delay: i * 0.36 }}
          />
        </g>
      ))}
    </svg>
  );
}

const TILES = Array.from({ length: 40 }, (_, i) => i);

/** A wall of kitchens, each one flickering as orders come in. */
function GroupArt() {
  return (
    <svg viewBox="0 0 220 140" className="h-full w-full" aria-hidden="true">
      {TILES.map((i) => {
        const x = 12 + (i % 10) * 20;
        const y = 14 + Math.floor(i / 10) * 30;
        // Deterministic, uneven rhythm so the wall never pulses in lockstep.
        const delay = ((i * 37) % 23) / 10;
        return (
          <motion.rect
            key={i}
            x={x}
            y={y}
            width="14"
            height="22"
            rx="4"
            className="fill-saffron"
            animate={{ opacity: [0.18, 1, 0.18] }}
            transition={{ duration: 2.3, repeat: Infinity, delay, ease: 'easeInOut' }}
          />
        );
      })}
    </svg>
  );
}

const AUDIENCES: Array<{
  who: string;
  headline: string;
  body: string;
  size: string;
  panel: string;
  art: ReactNode;
}> = [
  {
    who: 'The corner café',
    headline: 'Delivery, without buying a single scooter.',
    body: 'Switch it on this week. Our couriers turn up when your flat white and banana bread are ready, and the customer pays for delivery, not you.',
    size: 'One site',
    panel: 'bg-saffron text-espresso',
    art: <CafeArt />,
  },
  {
    who: 'The growing chain',
    headline: 'Every branch, the same standard.',
    body: 'One menu, one playbook and one set of numbers across every site, so the fifth branch runs as tightly as the first.',
    size: 'A few sites, and counting',
    panel: 'bg-tomato text-white',
    art: <ChainArt />,
  },
  {
    who: 'The group with a hundred kitchens',
    headline: 'All of them, on one screen.',
    body: 'Live orders, couriers and prep times for every brand and every kitchen, with the reports your finance team actually asks for.',
    size: 'Dozens of kitchens',
    panel: 'bg-espresso text-white',
    art: <GroupArt />,
  },
];

const CYCLE_MS = 5000;

/** Who Dishpatch is for: three panels, one per kind of business, each with its own animated scene. */
export function Audiences() {
  const ref = useRef<HTMLElement>(null);
  const inView = useInView(ref, { amount: 0.4 });
  const reduceMotion = useReducedMotion();
  const [active, setActive] = useState(0);
  const [hovering, setHovering] = useState(false);

  // Cycle through the panels while on screen; hovering one takes over.
  useEffect(() => {
    if (!inView || hovering || reduceMotion) return;
    const timer = setTimeout(() => setActive((a) => (a + 1) % AUDIENCES.length), CYCLE_MS);
    return () => clearTimeout(timer);
  }, [active, inView, hovering, reduceMotion]);

  return (
    <section id="who" ref={ref} className="scroll-mt-24 bg-cream-deep/60 py-24 md:py-32">
      <div className="mx-auto max-w-6xl px-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="max-w-xl font-display text-3xl font-semibold tracking-tight text-espresso md:text-5xl">
            One kitchen or a hundred, <span className="text-tomato italic">it fits.</span>
          </h2>
          <p className="max-w-sm text-espresso-soft">
            The same platform scales from a single counter to a whole group, without a new contract
            each time you grow.
          </p>
        </div>

        <div
          className="mt-12 flex flex-col gap-4 lg:h-[440px] lg:flex-row"
          onPointerLeave={() => setHovering(false)}
        >
          {AUDIENCES.map((item, index) => {
            const open = index === active;
            return (
              <motion.article
                key={item.who}
                layout
                transition={{ duration: 0.6, ease: EASE }}
                onPointerEnter={() => {
                  setHovering(true);
                  setActive(index);
                }}
                onFocus={() => setActive(index)}
                tabIndex={0}
                className={cn(
                  'relative flex min-h-[340px] flex-col overflow-hidden rounded-[2rem] p-7 outline-none focus-visible:ring-4 focus-visible:ring-tomato/40 lg:min-h-0',
                  item.panel,
                  open ? 'lg:flex-[2.2]' : 'lg:flex-1',
                )}
              >
                <motion.p
                  layout="position"
                  className="text-sm font-semibold tracking-wide opacity-80"
                >
                  {item.size}
                </motion.p>
                <motion.h3
                  layout="position"
                  className="mt-2 font-display text-2xl font-semibold md:text-3xl"
                >
                  {item.who}
                </motion.h3>

                <div className="mt-auto h-32 w-full max-w-[260px] self-end lg:h-36">{item.art}</div>

                <AnimatePresence initial={false}>
                  {(open || reduceMotion) && (
                    <motion.div
                      key="detail"
                      initial={{ opacity: 0, y: 16 }}
                      animate={{ opacity: 1, y: 0, transition: { delay: 0.25, duration: 0.4 } }}
                      exit={{ opacity: 0, transition: { duration: 0.15 } }}
                      className="mt-4 max-w-md"
                    >
                      <p className="font-display text-xl leading-snug font-semibold italic md:text-2xl">
                        {item.headline}
                      </p>
                      <p className="mt-2 leading-relaxed opacity-85">{item.body}</p>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* This panel's turn, while the panels cycle by themselves */}
                {open && inView && !hovering && !reduceMotion && (
                  <motion.span
                    key={`timer-${active}`}
                    aria-hidden="true"
                    className="absolute inset-x-7 top-0 h-1 origin-left rounded-full bg-current opacity-40"
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{ duration: CYCLE_MS / 1000, ease: 'linear' }}
                  />
                )}
              </motion.article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
