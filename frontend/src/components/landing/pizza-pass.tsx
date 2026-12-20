'use client';

import type { AnimationItem } from 'lottie-web';
import { AnimatePresence, motion, useInView, useReducedMotion } from 'motion/react';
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

type Layer = 'making' | 'scooter';

/** The hero piece: a pizza is made, boxed, labelled and handed to a courier, on a loop. */
export function PizzaPass() {
  const makingRef = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const making = useLottie(makingRef, '/lottie/pizza-making.json', false);
  const inView = useInView(stage, { margin: '100px 0px' });
  const inViewRef = useRef(inView);
  const reduceMotion = useReducedMotion();
  const [step, setStep] = useState(0);
  const [layer, setLayer] = useState<Layer>('making');
  const [labelled, setLabelled] = useState(false);
  const [ride, setRide] = useState(0);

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
        await play(making, [0, MAKING.end]);
        if (!alive) return;
        setLabelled(true);
        await wait(1600);
        if (!alive) return;

        setRide((r) => r + 1);
        setLayer('scooter');
        setStep(3);
        await wait(3300);
      }
    })();
    return () => {
      alive = false;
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
          className="absolute inset-[6%] rounded-full bg-cream-deep shadow-[inset_0_-12px_40px_rgba(212,61,25,0.08)]"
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
            scale: layer === 'making' ? 1 : 0.6,
            x: layer === 'making' ? '0%' : '30%',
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

        {/* The courier rides in to collect it */}
        <AnimatePresence>
          {layer === 'scooter' && (
            <motion.div
              key={ride}
              className="absolute inset-[8%]"
              initial={{ x: '-80%', opacity: 0 }}
              animate={{ x: ['-80%', '0%', '0%', '110%'], opacity: [0, 1, 1, 1] }}
              exit={{ opacity: 0 }}
              transition={{ duration: 3.4, times: [0, 0.35, 0.65, 1], ease: 'easeInOut' }}
            >
              <LottieSvg src="/lottie/scooter.json" className="size-full" />
            </motion.div>
          )}
        </AnimatePresence>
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
