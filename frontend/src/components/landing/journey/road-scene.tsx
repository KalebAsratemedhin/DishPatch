'use client';

import { motion, useMotionValueEvent, type MotionValue } from 'motion/react';
import { useLayoutEffect, useRef, useState } from 'react';
import { LottieSvg } from '../lottie-svg';

const ROAD = 'M 40 336 C 140 336, 150 252, 240 252 S 320 168, 380 160';
const HOME = { x: 380, y: 160 };

const BLOCKS: Array<[number, number, number, number]> = [
  [20, 30, 110, 70],
  [150, 30, 120, 90],
  [300, 24, 80, 60],
  [20, 150, 90, 110],
  [150, 290, 120, 70],
  [300, 230, 150, 60],
  [300, 320, 150, 60],
];

/** Stage 4: the courier rides to the door as the visitor scrolls. */
export function RoadScene({ progress }: { progress: MotionValue<number> }) {
  const routeRef = useRef<SVGPathElement>(null);
  const trailRef = useRef<SVGPathElement>(null);
  const riderRef = useRef<SVGGElement>(null);
  const [arrived, setArrived] = useState(false);

  function place(value: number) {
    const route = routeRef.current;
    if (!route) return;
    const length = route.getTotalLength();
    const point = route.getPointAtLength(value * length);
    riderRef.current?.setAttribute('transform', `translate(${point.x} ${point.y})`);
    if (trailRef.current) {
      trailRef.current.style.strokeDasharray = `${length}`;
      trailRef.current.style.strokeDashoffset = `${length * (1 - value)}`;
    }
    const done = value > 0.985;
    setArrived((current) => (current === done ? current : done));
  }

  useLayoutEffect(() => place(progress.get()));
  useMotionValueEvent(progress, 'change', place);

  return (
    <svg
      viewBox="0 0 480 400"
      className="block w-full"
      role="img"
      aria-label="A courier riding from the restaurant to the customer's door"
    >
      <rect width="480" height="400" fill="#f6e3c8" />
      {BLOCKS.map(([x, y, w, h], i) => (
        <rect key={i} x={x} y={y} width={w} height={h} rx="12" className="fill-crust" />
      ))}
      {[
        [56, 190, 16],
        [80, 214, 12],
        [200, 70, 14],
        [228, 86, 10],
        [340, 260, 13],
      ].map(([cx, cy, r]) => (
        <circle key={`${cx}`} cx={cx} cy={cy} r={r} fill="#2f8f5b" opacity="0.35" />
      ))}

      {/* Road */}
      <path d={ROAD} fill="none" stroke="#e5c9a6" strokeWidth="34" strokeLinecap="round" />
      <path
        ref={routeRef}
        d={ROAD}
        fill="none"
        stroke="#fffaf3"
        strokeWidth="28"
        strokeLinecap="round"
      />
      <path
        d={ROAD}
        fill="none"
        stroke="#2b1b14"
        strokeOpacity="0.15"
        strokeWidth="2"
        strokeDasharray="8 10"
      />
      <path
        ref={trailRef}
        d={ROAD}
        fill="none"
        strokeWidth="6"
        strokeLinecap="round"
        className="stroke-tomato"
      />

      {/* Kitchen */}
      <g transform="translate(14 270)">
        <rect width="60" height="48" rx="4" className="fill-espresso" />
        {[0, 1, 2, 3, 4].map((i) => (
          <path
            key={i}
            d={`M${i * 12} 0h12v10a6 6 0 0 1-12 0Z`}
            fill={i % 2 ? '#fff7ec' : '#f2542d'}
          />
        ))}
        <rect x="20" y="24" width="20" height="24" fill="#f6b33c" opacity="0.8" />
      </g>

      {/* Home */}
      <g transform={`translate(${HOME.x + 34} ${HOME.y - 62})`}>
        <path d="M-6 30 26 4 58 30Z" className="fill-tomato-deep" />
        <rect x="0" y="28" width="52" height="40" className="fill-cream" />
        <rect x="6" y="36" width="12" height="11" className="fill-saffron" />
        <rect x="30" y="40" width="14" height="28" className="fill-saffron" />
        <motion.rect
          x="30"
          y="40"
          width="14"
          height="28"
          className="fill-espresso"
          style={{ originX: 0, originY: 0.5 }}
          animate={{ scaleX: arrived ? 0.2 : 1 }}
          transition={{ duration: 0.5, ease: 'easeOut' }}
        />
      </g>

      {/* Courier */}
      <g ref={riderRef}>
        {/* Lottie rider: wheels sit at 70% of the canvas, the bike spans 42–86% across */}
        <foreignObject x="-96" y="-105" width="150" height="150">
          <LottieSvg src="/lottie/scooter.json" className="size-full" />
        </foreignObject>
      </g>

      {/* Arrival note */}
      <motion.g
        initial={false}
        animate={{ opacity: arrived ? 1 : 0, y: arrived ? 0 : 8 }}
        transition={{ duration: 0.5 }}
      >
        <text
          x="236"
          y="120"
          textAnchor="end"
          className="font-display"
          fontSize="22"
          fontStyle="italic"
          fill="#2b1b14"
        >
          18:56. Still hot.
        </text>
        <path
          d="M234 104c50-6 110-2 160 22"
          fill="none"
          stroke="#2b1b14"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="m384 117 11 10-14 4"
          fill="none"
          stroke="#2b1b14"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </motion.g>
    </svg>
  );
}
