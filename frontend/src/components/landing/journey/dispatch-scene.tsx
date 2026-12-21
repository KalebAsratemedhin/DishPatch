'use client';

import { useAnimate, useReducedMotion } from 'motion/react';
import { useEffect } from 'react';

const AXIS_START = 150;
const PX_PER_MIN = 15;
const at = (minutesAfter1830: number) => AXIS_START + minutesAfter1830 * PX_PER_MIN;
const READY_X = at(12); // 18:42

const LANES = [
  {
    name: 'Amira',
    initials: 'AM',
    tone: '#b84a2b',
    jobs: [
      [2, 9],
      [10.5, 19],
    ],
  },
  { name: 'Sam', initials: 'SA', tone: '#2f8f5b', jobs: [[1, 8]] },
  { name: 'Jonah', initials: 'JO', tone: '#2b1b14', jobs: [[6, 18]] },
] as const;
const LANE_Y = (i: number) => 124 + i * 72;
const CHOSEN = 1;

/** Stage 3: the new order looks for a courier, finds a clash, and slots in with Sam at 18:42. */
export function DispatchScene() {
  const [scope, animate] = useAnimate();
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    const dropToLane = (lane: number) => LANE_Y(lane) - LANE_Y(CHOSEN);
    if (reduceMotion) {
      void animate([
        ['.d-ready', { opacity: 1 }, { duration: 0 }],
        ['.d-job', { opacity: 1, x: 0, y: 0 }, { duration: 0, at: 0 }],
        ['.d-confirm', { opacity: 1 }, { duration: 0, at: 0 }],
        ['.d-lane-1', { stroke: '#2f8f5b' }, { duration: 0, at: 0 }],
      ]);
      return;
    }
    void animate([
      [
        '.d-ready',
        { opacity: [0, 1], scaleY: [0, 1] },
        { duration: 0.6, ease: 'easeOut', delay: 0.3 },
      ],
      [
        '.d-job',
        { opacity: [0, 1], x: [120, 0], y: [-110, dropToLane(0)] },
        { duration: 0.7, ease: [0.22, 1, 0.36, 1] },
      ],
      ['.d-clash-0', { opacity: [0, 1, 0, 1, 0] }, { duration: 0.6, at: '-0.05' }],
      ['.d-job', { x: [0, -7, 7, -5, 5, 0] }, { duration: 0.45, at: '<' }],
      ['.d-job', { y: dropToLane(2) }, { duration: 0.55, ease: [0.65, 0, 0.35, 1] }],
      ['.d-clash-2', { opacity: [0, 1, 0, 1, 0] }, { duration: 0.6, at: '-0.05' }],
      ['.d-job', { x: [0, -7, 7, -5, 5, 0] }, { duration: 0.45, at: '<' }],
      ['.d-job', { y: 0 }, { type: 'spring', stiffness: 260, damping: 18 }],
      ['.d-lane-1', { stroke: '#2f8f5b' }, { duration: 0.3, at: '-0.2' }],
      ['.d-avatar-1', { scale: [1, 1.18, 1] }, { duration: 0.45, at: '<' }],
      ['.d-confirm', { opacity: [0, 1], y: [10, 0] }, { duration: 0.5, at: '+0.1' }],
    ]);
  }, [animate, reduceMotion]);

  return (
    <svg
      ref={scope}
      viewBox="0 0 480 400"
      className="block w-full"
      role="img"
      aria-label="The order being scheduled with a courier who is free when the food is ready"
    >
      {/* Time axis */}
      {[0, 5, 10, 15, 20].map((m) => (
        <g key={m}>
          <line x1={at(m)} x2={at(m)} y1="56" y2="318" stroke="#2b1b14" strokeOpacity="0.07" />
          <text x={at(m)} y="44" textAnchor="middle" fontSize="11" fill="#5c463a">
            18:{(30 + m).toString().padStart(2, '0')}
          </text>
        </g>
      ))}

      {LANES.map((lane, i) => {
        const y = LANE_Y(i);
        return (
          <g key={lane.name}>
            <rect
              x="136"
              y={y - 27}
              width="324"
              height="54"
              rx="14"
              fill="#fffaf3"
              strokeWidth="2.5"
              stroke="#2b1b14"
              strokeOpacity="0.06"
              className={`d-lane-${i}`}
            />
            <g transform={`translate(70 ${y})`}>
              <g className={`d-avatar-${i} svg-center`}>
                <circle r="22" fill={lane.tone} />
                <text y="4.5" textAnchor="middle" fontSize="13" fontWeight="700" fill="#fff">
                  {lane.initials}
                </text>
              </g>
            </g>
            <text x="70" y={y + 40} textAnchor="middle" fontSize="11" fill="#5c463a">
              {lane.name}
            </text>
            {lane.jobs.map(([from, to]) => (
              <rect
                key={from}
                x={at(from)}
                y={y - 15}
                width={(to - from) * PX_PER_MIN}
                height="30"
                rx="9"
                className="fill-crust"
              />
            ))}
            {i !== CHOSEN && (
              <rect
                x={READY_X}
                y={y - 15}
                width={6 * PX_PER_MIN}
                height="30"
                rx="9"
                fill="#9c3d22"
                opacity="0"
                className={`d-clash-${i}`}
              />
            )}
          </g>
        );
      })}

      {/* Food ready marker */}
      <g className="d-ready" style={{ transformOrigin: `${READY_X}px 62px` }} opacity="0">
        <line
          x1={READY_X}
          x2={READY_X}
          y1="72"
          y2="318"
          strokeWidth="2.5"
          strokeDasharray="5 5"
          className="stroke-tomato"
        />
        <rect x={READY_X - 62} y="65" width="124" height="22" rx="11" className="fill-tomato" />
        <text x={READY_X} y="80" textAnchor="middle" fontSize="10" fontWeight="700" fill="#fff">
          FOOD READY 18:42
        </text>
      </g>

      {/* The new job */}
      <g className="d-job" opacity="0">
        <rect
          x={READY_X}
          y={LANE_Y(CHOSEN) - 17}
          width={6 * PX_PER_MIN}
          height="34"
          rx="10"
          className="fill-tomato"
        />
        <text x={READY_X + 10} y={LANE_Y(CHOSEN) + 4} fontSize="11" fontWeight="700" fill="#fff">
          #2841
        </text>
      </g>

      <text
        x="240"
        y="370"
        textAnchor="middle"
        className="d-confirm font-display"
        fontSize="20"
        fontStyle="italic"
        fill="#2b1b14"
        opacity="0"
      >
        Sam picks it up at 18:42, on the dot.
      </text>
    </svg>
  );
}
