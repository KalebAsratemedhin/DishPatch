'use client';

import type { AnimationItem } from 'lottie-web';
import { useInView, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@dishpatch/ui/lib/utils';

/** Loads a Lottie animation from /public and renders it as inline SVG (SVG-only player, loaded lazily). */
export function useLottie(
  container: React.RefObject<HTMLDivElement | null>,
  src: string,
  loop: boolean,
) {
  const [animation, setAnimation] = useState<AnimationItem | null>(null);
  useEffect(() => {
    let item: AnimationItem | undefined;
    let cancelled = false;
    (async () => {
      const [{ default: lottie }, data] = await Promise.all([
        import('lottie-web/build/player/lottie_svg'),
        fetch(src).then((r) => r.json()),
      ]);
      if (cancelled || !container.current) return;
      item = lottie.loadAnimation({
        container: container.current,
        renderer: 'svg',
        loop,
        autoplay: false,
        animationData: data,
        rendererSettings: { preserveAspectRatio: 'xMidYMid meet' },
      });
      setAnimation(item);
    })();
    return () => {
      cancelled = true;
      item?.destroy();
      setAnimation(null);
    };
  }, [container, src, loop]);
  return animation;
}

/**
 * A looping Lottie that plays only while on screen. With reduced motion it holds one frame.
 */
export function LottieSvg({
  src,
  className,
  speed = 1,
  stillFrame = 0,
  paused = false,
}: {
  src: string;
  className?: string;
  speed?: number;
  stillFrame?: number;
  /** Holds the current frame, e.g. a parked scooter whose wheels should not turn. */
  paused?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const animation = useLottie(ref, src, true);
  const inView = useInView(ref, { margin: '100px 0px' });
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (!animation) return;
    animation.setSpeed(speed);
    if (reduceMotion) animation.goToAndStop(stillFrame, true);
    else if (inView && !paused) animation.play();
    else animation.pause();
  }, [animation, inView, reduceMotion, speed, stillFrame, paused]);

  return <div ref={ref} aria-hidden="true" className={cn('[&>svg]:block', className)} />;
}
