'use client';

import type { AnimationItem } from 'lottie-web';
import { animate, AnimatePresence, motion, useInView, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { LottieSvg, useLottie } from './lottie-svg';

const EASE = [0.22, 1, 0.36, 1] as const;

const CAPTIONS = [
  { time: '18:31', text: 'Dough stretched, sauce on' },
  { time: '18:34', text: 'Topped, baked and steaming' },
  { time: '18:41', text: 'Boxed and labelled for Sam' },
  { time: '18:42', text: 'Handed over. On its way.' },
];

/**
 * Frames of `pizza-making.json` (60 fps): the dough is sauced and cheesed, topped from ~80,
 * the box slides in at ~145, and the printed lid is shut by ~228. It fades out after ~300.
 */
const MAKING = { end: 270, topped: 80, boxed: 145, still: 130 } as const;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Resolves when a non-looping segment finishes. */
function play(item: AnimationItem, segment: readonly [number, number]) {
  return new Promise<void>((resolve) => {
    const done = () => {
      item.removeEventListener('complete', done);
      resolve();
    };
    item.addEventListener('complete', done);
    item.playSegments([segment[0], segment[1]], true);
  });
}

/** Where the rider is drawn inside `scooter.json`, as fractions of the square. */
const RIDER = { left: 0.42, right: 0.86, top: 0.284, bottom: 0.702 } as const;
/** How small the courier starts on the road below the text (further away). */
const ROAD_SCALE = 0.72;
/** The rider layer's inset inside the stage (`inset-[8%]`). */
const RIDER_INSET = 0.08;

/** Translations of the rider layer (px) for each point of its route. */
interface Route {
  /** Just off the hero's left edge. */
  enterX: number;
  /** Parked at the lower left, waiting for the pizza. */
  parkX: number;
  parkY: number;
  /** Where the road under the hero text ends and it turns up to the pizza (side-by-side layout). */
  turnX: number | null;
  /** Just off the hero's right edge. */
  leaveX: number;
}

/**
 * Measures the route from the stage, which never moves: the rider itself may still carry the
 * last loop's transform (a reset only lands on the next frame), which would skew every distance.
 */
function measureRoute(rider: HTMLElement): Route | null {
  const section = rider.closest('section');
  const stage = rider.parentElement;
  if (!section || !stage) return null;
  const bounds = section.getBoundingClientRect();
  const area = stage.getBoundingClientRect();
  const box = {
    left: area.left + RIDER_INSET * area.width,
    top: area.top + RIDER_INSET * area.height,
    width: (1 - 2 * RIDER_INSET) * area.width,
    height: (1 - 2 * RIDER_INSET) * area.height,
  };
  const width = (RIDER.right - RIDER.left) * box.width;
  const height = (RIDER.bottom - RIDER.top) * box.height;
  const centre = box.left + ((RIDER.left + RIDER.right) / 2) * box.width;
  const bottom = box.top + RIDER.bottom * box.height;
  const small = (ROAD_SCALE * width) / 2;
  const enterX = bounds.left - (centre + small);
  const leaveX = bounds.right - (centre - width / 2);

  const text = section.querySelector('[data-hero-text]')?.getBoundingClientRect();
  if (text && text.right < box.left + RIDER.left * box.width) {
    // Side by side: parked on the road under the hero text, below its left edge.
    const roadBottom = Math.min(text.bottom + 24 + ROAD_SCALE * height, bounds.bottom - 12);
    return {
      enterX,
      parkX: text.left - (centre - small),
      parkY: roadBottom - bottom,
      turnX: text.right - centre,
      leaveX,
    };
  }
  // Stacked: parked at the lower left of the stage.
  return {
    enterX,
    parkX: Math.max(bounds.left + 12, area.left) - (centre - small),
    parkY: area.bottom - 0.03 * area.height - bottom,
    turnX: null,
    leaveX,
  };
}

/** The next courier rides in from the left edge and parks. */
async function rideToPark(rider: HTMLElement, route: Route) {
  await animate(
    rider,
    { opacity: 1, x: route.enterX, y: route.parkY, scale: ROAD_SCALE },
    { duration: 0 },
  );
  await animate(rider, { x: [route.enterX, route.parkX] }, { duration: 1.8, ease: 'easeOut' });
}

/** From the parking spot to the pizza: along the road, then a curve up (x eases out, y in). */
async function rideToPizza(rider: HTMLElement, route: Route) {
  const { parkX, parkY, turnX } = route;
  if (turnX === null || turnX <= parkX) {
    await animate(
      rider,
      { x: [parkX, 0], y: [parkY, 0], scale: [ROAD_SCALE, 1] },
      { duration: 2, ease: 'easeInOut' },
    );
    return;
  }
  const times = [0, 0.55, 1];
  await animate(
    rider,
    { x: [parkX, turnX, 0], y: [parkY, parkY, 0], scale: [ROAD_SCALE, ROAD_SCALE, 1] },
    {
      x: { duration: 3.2, times, ease: ['easeIn', 'easeOut'] },
      y: { duration: 3.2, times, ease: ['linear', 'easeIn'] },
      scale: { duration: 3.2, times, ease: ['linear', 'easeInOut'] },
    },
  );
}

type Layer = 'making' | 'collected';

/** The hero piece: a pizza is made, boxed, labelled and handed to a courier, on a loop. */
export function PizzaPass() {
  const makingRef = useRef<HTMLDivElement>(null);
  const riderRef = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const making = useLottie(makingRef, '/lottie/pizza-making.json', false);
  const inView = useInView(stage, { margin: '100px 0px' });
  const inViewRef = useRef(inView);
  const reduceMotion = useReducedMotion();
  const [step, setStep] = useState(0);
  const [layer, setLayer] = useState<Layer>('making');
  const [labelled, setLabelled] = useState(false);
  // The courier's wheels only turn while it is moving.
  const [parked, setParked] = useState(true);

  useEffect(() => {
    inViewRef.current = inView;
  }, [inView]);

  useEffect(() => {
    if (!making) return;
    if (reduceMotion) {
      making.goToAndStop(MAKING.still, true);
      return;
    }
    // Drawn at 60 fps; a slower pace lets each step read.
    making.setSpeed(0.6);
    // Captions follow the animation itself.
    const onFrame = () => {
      const frame = making.currentFrame;
      setStep((current) =>
        current > 2 ? current : frame >= MAKING.boxed ? 2 : frame >= MAKING.topped ? 1 : 0,
      );
    };
    making.addEventListener('enterFrame', onFrame);
    let alive = true;
    const whenVisible = async () => {
      while (alive && !inViewRef.current) await wait(300);
    };
    (async () => {
      while (alive) {
        await whenVisible();
        making.goToAndStop(0, true);
        setLabelled(false);
        setLayer('making');
        setStep(0);
        const rider = riderRef.current;
        const route = rider && measureRoute(rider);
        if (!rider || !route) return;

        // A courier rides in and waits at the lower left while the pizza is made.
        setParked(false);
        const parking = rideToPark(rider, route).then(() => setParked(true));
        await play(making, [0, MAKING.end]);
        await parking;
        if (!alive) return;
        setLabelled(true);
        await wait(1200);
        if (!alive) return;

        // Packed: it goes to the pizza, collects the box, and rides off the right edge.
        setParked(false);
        await rideToPizza(rider, route);
        if (!alive) return;
        // The label leaves with the box, so no trace of it lingers into the next loop.
        setLabelled(false);
        setLayer('collected');
        setStep(3);
        await wait(700);
        if (!alive) return;
        // Fades only as it reaches the edge.
        await animate(
          rider,
          { x: [0, route.leaveX], opacity: [1, 1, 0] },
          {
            x: { duration: 2.6, ease: 'easeIn' },
            opacity: { duration: 2.6, times: [0, 0.9, 1], ease: 'linear' },
          },
        );
        await wait(400);
      }
    })();
    return () => {
      alive = false;
      if (riderRef.current) void animate(riderRef.current, { opacity: 0 }, { duration: 0 });
      making.removeEventListener('enterFrame', onFrame);
    };
  }, [making, reduceMotion]);

  const caption = CAPTIONS[reduceMotion ? 1 : step]!;
  const fade = { duration: 0.45, ease: EASE };

  return (
    <figure className="relative mx-auto w-full max-w-[480px]">
      <div
        ref={stage}
        role="img"
        aria-label="A pizza being made, boxed, labelled and handed to a courier"
        className="relative aspect-square"
      >
        <div
          aria-hidden="true"
          className="absolute inset-[6%] rounded-full bg-cream-deep shadow-[inset_0_-12px_40px_rgba(156,61,34,0.08)]"
        />
        <div
          aria-hidden="true"
          className="absolute inset-x-[16%] bottom-[4%] h-6 rounded-[50%] bg-espresso/15 blur-xl"
        />

        {/* The pizza is made and boxed, then the label lands on the lid */}
        <motion.div
          className="absolute inset-0"
          initial={false}
          animate={{
            opacity: layer === 'making' ? 1 : 0,
            scale: layer === 'making' ? 1 : 0.7,
            x: layer === 'making' ? '0%' : '12%',
          }}
          transition={fade}
        >
          <div ref={makingRef} className="size-full [&>svg]:block" />
          <motion.div
            className="absolute top-[38%] left-[71%] -translate-x-1/2 -translate-y-1/2 rounded-lg border-2 border-dashed border-white/70 bg-tomato px-3 py-1.5 text-center text-white shadow-lg"
            initial={false}
            animate={{
              opacity: labelled ? 1 : 0,
              scale: labelled ? 1 : 1.6,
              rotate: labelled ? 8 : 20,
            }}
            transition={{ type: 'spring', stiffness: 380, damping: 18 }}
          >
            <p className="font-display text-lg leading-none font-bold">#2841</p>
            <p className="mt-1 text-[9px] font-semibold tracking-[0.15em]">SAM · 18:42</p>
          </motion.div>
        </motion.div>

        {/* The courier, moved along its route; it rides beyond the stage, clipped by the hero */}
        {!reduceMotion && (
          <div
            ref={riderRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-[8%] z-10 opacity-0"
            style={{
              transformOrigin: `${((RIDER.left + RIDER.right) / 2) * 100}% ${RIDER.bottom * 100}%`,
            }}
          >
            <LottieSvg src="/lottie/scooter.json" className="size-full" paused={parked} />
          </div>
        )}
      </div>

      <figcaption
        className="mt-4 flex h-8 items-baseline justify-center gap-3 overflow-hidden"
        aria-live="off"
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={caption.time}
            initial={{ y: 18, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -18, opacity: 0 }}
            transition={{ duration: 0.35, ease: EASE }}
            className="flex items-baseline gap-3"
          >
            <span className="font-display text-lg font-semibold text-tomato tabular-nums">
              {caption.time}
            </span>
            <span className="text-espresso-soft">{caption.text}</span>
          </motion.span>
        </AnimatePresence>
      </figcaption>
    </figure>
  );
}
