'use client';

import { motion } from 'motion/react';
import { LottieSvg } from '../lottie-svg';

const FLAMES = [
  { x: 176, h: 1 },
  { x: 204, h: 1.25 },
  { x: 240, h: 1.4 },
  { x: 276, h: 1.2 },
  { x: 304, h: 0.95 },
];

const FLAME = 'M0 0C-10 0-11-13-5-22-2-28 0-33 0-38c4 9 11 17 10 29C9-3 6 0 0 0Z';

/** Stage 2: a wok being tossed over a live flame, with the prep clock running. */
export function WokScene() {
  return (
    <svg
      viewBox="0 0 480 400"
      className="block w-full"
      role="img"
      aria-label="A pan of vegetables being tossed over a flame"
    >
      {/* Flames */}
      {FLAMES.map((flame, i) => (
        <g key={flame.x} transform={`translate(${flame.x} 316) scale(${flame.h})`}>
          <motion.path
            d={FLAME}
            className="fill-tomato"
            style={{ originX: 0.5, originY: 1 }}
            animate={{ scaleY: [1, 1.3, 0.85, 1.2, 1], scaleX: [1, 0.9, 1.06, 0.92, 1] }}
            transition={{ duration: 0.6 + i * 0.09, repeat: Infinity, ease: 'easeInOut' }}
          />
          <motion.path
            d={FLAME}
            className="fill-saffron"
            style={{ originX: 0.5, originY: 1, scale: 0.55 }}
            animate={{ scaleY: [0.55, 0.75, 0.5, 0.7, 0.55] }}
            transition={{ duration: 0.5 + i * 0.07, repeat: Infinity, ease: 'easeInOut' }}
          />
        </g>
      ))}

      {/* The pan, tossing over the flame (Lottie). Its artwork rests at 82% of the canvas height. */}
      <foreignObject x="123" y="53" width="300" height="300">
        <LottieSvg src="/lottie/wok.json" className="size-full" stillFrame={20} />
      </foreignObject>

      {/* Steam */}
      {[206, 246, 286].map((x, i) => (
        <motion.path
          key={x}
          d={`M${x} 196c-10-12 10-22 0-34s10-22 0-34`}
          fill="none"
          stroke="#fff"
          strokeWidth="6"
          strokeLinecap="round"
          animate={{ opacity: [0, 0.8, 0], y: [0, -40] }}
          transition={{ duration: 2.2, repeat: Infinity, delay: i * 0.7, ease: 'easeOut' }}
        />
      ))}

      {/* Stove and counter */}
      <rect x="0" y="330" width="480" height="70" className="fill-crust" />
      <rect x="70" y="316" width="340" height="20" rx="7" fill="#3a2a22" />
      <circle cx="104" cy="326" r="5" fill="#8a7468" />
      <circle cx="376" cy="326" r="5" fill="#8a7468" />

      {/* Prep clock */}
      <g transform="translate(400 74)">
        <circle r="40" fill="#fff" />
        <circle r="31" fill="none" strokeWidth="7" className="stroke-cream-deep" />
        <motion.circle
          r="31"
          fill="none"
          strokeWidth="7"
          strokeLinecap="round"
          className="stroke-tomato"
          transform="rotate(-90)"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 8, repeat: Infinity, ease: 'linear' }}
        />
        <text
          y="3"
          textAnchor="middle"
          className="font-display"
          fontSize="18"
          fontWeight="600"
          fill="#2b1b14"
        >
          12
        </text>
        <text
          y="16"
          textAnchor="middle"
          fontSize="8"
          fontWeight="600"
          letterSpacing="1"
          fill="#5c463a"
        >
          MIN
        </text>
      </g>
    </svg>
  );
}
