'use client';

import {
  animate,
  AnimatePresence,
  motion,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useTransform,
} from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@dishpatch/ui/lib/utils';
import { DispatchScene } from './dispatch-scene';
import { RoadScene } from './road-scene';
import { TicketScene } from './ticket-scene';
import { WokScene } from './wok-scene';

const STAGES = [
  {
    title: 'The order lands',
    body: 'Web, app, phone or partner: every order prints at your pass the second it is placed, with prep time and notes.',
  },
  {
    title: 'The kitchen fires',
    body: 'Your team cooks the way it always has. Dishpatch keeps an eye on the prep clock so nothing waits on the pass.',
  },
  {
    title: 'A courier is scheduled',
    body: 'We find the rider who is free the minute the food is ready. Not ten minutes early, not ten late.',
  },
  {
    title: 'It arrives hot',
    body: 'The customer follows the ride live. You get a delivered time on every order, and a regular who orders again.',
  },
];

/** How long each stage plays before the next one starts, in seconds. */
const DURATIONS = [5, 5, 5.5, 6.5];

const EASE = [0.22, 1, 0.36, 1] as const;

export function OrderJourney() {
  const sectionRef = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: sectionRef, offset: ['start start', 'end end'] });
  const reduceMotion = useReducedMotion();
  // 0 → 1 through the current stage while it plays by itself: fills its bar, drives the ride.
  const elapsed = useMotionValue(0);
  const [stage, setStageState] = useState(0);
  const stageRef = useRef(0);
  /** Changes stage and restarts its timer. */
  const setStage = (next: number) => {
    if (next === stageRef.current) return;
    stageRef.current = next;
    elapsed.set(0);
    setStageState(next);
  };
  const [pinned, setPinned] = useState(false);
  // Scrolling through the last stage also moves the courier along.
  const scrolledRide = useTransform(scrollYProgress, [0.77, 0.97], [0, 1], { clamp: true });
  // Updated only from motion-value events, never during render: the road scene sets state
  // when this changes, and a render-time update would set it while this component renders.
  const ride = useMotionValue(0);
  const updateRide = () =>
    ride.set(Math.max(scrolledRide.get(), Math.min(1, Math.max(0, (elapsed.get() - 0.05) / 0.8))));
  useMotionValueEvent(scrolledRide, 'change', updateRide);
  useMotionValueEvent(elapsed, 'change', updateRide);

  // Scrolling picks the stage: each quarter of the pinned section is one stage.
  const checkPinned = () => {
    const rect = sectionRef.current?.getBoundingClientRect();
    if (rect) setPinned(rect.top <= 1 && rect.bottom >= window.innerHeight - 1);
  };
  useEffect(checkPinned, []);
  // Section progress sits at 0 both before the section and at the moment it pins,
  // so pinning is checked on every page scroll instead.
  const { scrollY } = useScroll();
  useMotionValueEvent(scrollY, 'change', checkPinned);
  useMotionValueEvent(scrollYProgress, 'change', (value) => {
    const next = Math.min(STAGES.length - 1, Math.floor(value * STAGES.length));
    setStage(next);
  });

  /** Moves the page to the start of a stage, so scroll position and stage stay in step. */
  function scrollToStage(index: number) {
    const section = sectionRef.current;
    if (!section) return;
    const travel = section.offsetHeight - window.innerHeight;
    const top = section.offsetTop + travel * ((index + 0.02) / STAGES.length);
    window.scrollTo({ top, behavior: 'instant' });
  }

  // The stages play by themselves while the section is pinned; scrolling still picks the stage.
  // Each change also moves the scroll position to that stage, which is invisible while pinned,
  // so the visitor's next scroll carries on from the stage they are looking at.
  const timedStage = useRef(-1);
  useEffect(() => {
    if (reduceMotion || !pinned) return;
    // A new stage starts its timer from zero (the previous timer may have just written 1).
    if (timedStage.current !== stage) {
      timedStage.current = stage;
      elapsed.set(0);
    }
    const controls = animate(elapsed, 1, {
      duration: (1 - elapsed.get()) * DURATIONS[stage]!,
      ease: 'linear',
      onComplete: () => {
        if (stage < STAGES.length - 1) {
          setStage(stage + 1);
          scrollToStage(stage + 1);
        } else {
          setStage(0);
          scrollToStage(0);
        }
      },
    });
    return () => controls.stop();
  }, [stage, pinned, reduceMotion, elapsed]);

  function goTo(index: number) {
    setStage(index);
    scrollToStage(index);
  }

  return (
    <section
      id="journey"
      ref={sectionRef}
      aria-label="The life of an order"
      className="relative h-[320vh] bg-cream-deep/60"
    >
      <div className="sticky top-0 flex h-svh items-center overflow-hidden">
        <div className="mx-auto grid w-full max-w-6xl items-center gap-6 px-5 pt-20 pb-6 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16 lg:pt-16">
          <div className="order-2 lg:order-1">
            <h2 className="font-display text-3xl font-semibold tracking-tight text-espresso md:text-5xl">
              The life of an order
            </h2>

            <div className="relative mt-6 lg:mt-10">
              <ol className="lg:space-y-5">
                {STAGES.map((item, index) => {
                  const active = index === stage;
                  return (
                    <li
                      key={item.title}
                      className={cn('relative lg:pl-8', !active && 'hidden lg:block')}
                    >
                      {/* This stage's timer */}
                      <div className="absolute top-1 bottom-1 left-0 hidden w-0.5 overflow-hidden rounded-full bg-espresso/10 lg:block">
                        <motion.div
                          style={{ scaleY: active ? elapsed : index < stage ? 1 : 0 }}
                          className="h-full w-full origin-top rounded-full bg-tomato"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => goTo(index)}
                        className={cn(
                          'flex items-baseline gap-4 text-left transition-colors duration-300',
                          active ? 'text-espresso' : 'text-espresso/30 hover:text-espresso/60',
                        )}
                      >
                        <span className="font-display text-sm tabular-nums">0{index + 1}</span>
                        <span className="font-display text-2xl font-semibold md:text-3xl">
                          {item.title}
                        </span>
                      </button>
                      <AnimatePresence initial={false}>
                        {active && (
                          <motion.p
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: 'auto', opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={{ duration: 0.4, ease: EASE }}
                            className="overflow-hidden pl-9 text-base leading-relaxed text-espresso-soft md:text-lg"
                          >
                            <span className="block max-w-md pt-2">{item.body}</span>
                          </motion.p>
                        )}
                      </AnimatePresence>
                    </li>
                  );
                })}
              </ol>
              <div className="mt-6 flex gap-2 lg:hidden">
                {STAGES.map((item, index) => (
                  <button
                    key={item.title}
                    type="button"
                    onClick={() => goTo(index)}
                    aria-label={`Show step ${index + 1}: ${item.title}`}
                    aria-current={index === stage}
                    className="h-1.5 flex-1 overflow-hidden rounded-full bg-espresso/10"
                  >
                    <motion.span
                      style={{ scaleX: index === stage ? elapsed : index < stage ? 1 : 0 }}
                      className="block h-full origin-left rounded-full bg-tomato"
                    />
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="order-1 lg:order-2">
            <div className="relative mx-auto aspect-[6/5] w-full max-w-[min(560px,62svh)] overflow-hidden rounded-[2rem] bg-cream shadow-[0_30px_60px_-30px_rgba(43,27,20,0.35)] ring-1 ring-espresso/5 lg:max-w-[560px]">
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.div
                  key={stage}
                  initial={{ opacity: 0, scale: 1.04 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.97 }}
                  transition={{ duration: 0.5, ease: EASE }}
                  className="absolute inset-0"
                >
                  {stage === 0 && <TicketScene />}
                  {stage === 1 && <WokScene />}
                  {stage === 2 && <DispatchScene />}
                  {stage === 3 && <RoadScene progress={ride} />}
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
