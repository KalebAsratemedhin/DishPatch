'use client';

import { motion } from 'motion/react';
import { ticketPath } from '../svg-utils';

const TICKET = ticketPath(100, 168);

interface TicketProps {
  channel: string;
  tone: string;
  number: string;
  items: string[];
  ready: string;
}

function Ticket({ channel, tone, number, items, ready }: TicketProps) {
  return (
    <g>
      <path d={TICKET} fill="#fffdf8" stroke="#2b1b14" strokeOpacity="0.08" />
      <rect x="10" y="22" width={channel.length * 7 + 14} height="17" rx="8.5" fill={tone} />
      <text x="17" y="34" fontSize="9" fontWeight="700" letterSpacing="1" fill="#2b1b14">
        {channel}
      </text>
      <text x="10" y="64" className="font-display" fontSize="19" fontWeight="600" fill="#2b1b14">
        {number}
      </text>
      {items.map((item, i) => (
        <text key={item} x="10" y={86 + i * 15} fontSize="10" fill="#5c463a">
          {item}
        </text>
      ))}
      <line
        x1="10"
        x2="90"
        y1="126"
        y2="126"
        stroke="#2b1b14"
        strokeOpacity="0.25"
        strokeDasharray="3 3"
      />
      <text x="10" y="144" fontSize="10" fontWeight="700" fill="#2b1b14">
        Ready {ready}
      </text>
    </g>
  );
}

const HANGING: Array<TicketProps & { x: number }> = [
  {
    x: 48,
    channel: 'PHONE',
    tone: '#cfe6d8',
    number: '#2839',
    items: ['1 × Shoyu ramen', '1 × Gyoza'],
    ready: '18:36',
  },
  {
    x: 170,
    channel: 'PARTNER',
    tone: '#eadbc8',
    number: '#2840',
    items: ['2 × Flat white', '1 × Croissant'],
    ready: '18:38',
  },
];

/** Stage 1: a new web order lands on the kitchen ticket rail and the pass bell rings. */
export function TicketScene() {
  return (
    <svg
      viewBox="0 0 480 400"
      className="block w-full"
      role="img"
      aria-label="A new order ticket arriving on the kitchen rail"
    >
      {/* Back wall tiles */}
      <g stroke="#2b1b14" strokeOpacity="0.05">
        {Array.from({ length: 9 }, (_, i) => (
          <line key={`h${i}`} x1="0" x2="480" y1={i * 40 + 20} y2={i * 40 + 20} />
        ))}
        {Array.from({ length: 13 }, (_, i) => (
          <line key={`v${i}`} y1="0" y2="300" x1={i * 40} x2={i * 40} />
        ))}
      </g>

      {HANGING.map(({ x, ...ticket }, i) => (
        <g key={ticket.number} transform={`translate(${x} 70)`}>
          <motion.g
            style={{ originX: 0.5, originY: 0 }}
            animate={{ rotate: [-1.2, 1.2] }}
            transition={{
              duration: 2.4 + i * 0.4,
              repeat: Infinity,
              repeatType: 'mirror',
              ease: 'easeInOut',
            }}
          >
            <Ticket {...ticket} />
          </motion.g>
        </g>
      ))}

      {/* The new one */}
      <g transform="translate(292 70)">
        <motion.g
          style={{ originX: 0.5, originY: 0 }}
          initial={{ x: 240, rotate: 22, opacity: 0 }}
          animate={{ x: 0, rotate: 0, opacity: 1 }}
          transition={{
            x: { duration: 0.7, ease: [0.22, 1, 0.36, 1], delay: 0.3 },
            opacity: { duration: 0.2, delay: 0.3 },
            rotate: { type: 'spring', stiffness: 90, damping: 6, delay: 0.55 },
          }}
        >
          <Ticket
            channel="WEB"
            tone="#fcd9cd"
            number="#2841"
            items={['2 × Margherita', '1 × Tiramisu', 'Extra basil']}
            ready="18:42"
          />
        </motion.g>
      </g>

      {/* Rail */}
      <rect x="24" y="60" width="432" height="18" rx="9" fill="#9b8b80" />
      <rect x="24" y="62" width="432" height="5" rx="2.5" fill="#fff" opacity="0.35" />

      {/* Counter */}
      <rect x="0" y="300" width="480" height="100" className="fill-crust" />
      <rect x="0" y="300" width="480" height="8" fill="#2b1b14" opacity="0.08" />

      {/* Pass bell */}
      <g transform="translate(240 300)">
        <ellipse cx="0" cy="0" rx="62" ry="10" fill="#5c463a" />
        <path d="M-50-6a50 46 0 0 1 100 0Z" fill="#d4a64a" />
        <path
          d="M-34-22a40 34 0 0 1 22-22"
          stroke="#fff"
          strokeOpacity="0.45"
          strokeWidth="5"
          strokeLinecap="round"
          fill="none"
        />
        <motion.g
          initial={{ y: 0 }}
          animate={{ y: [0, 6, 0] }}
          transition={{ duration: 0.25, delay: 1.25, times: [0, 0.4, 1] }}
        >
          <rect x="-4" y="-62" width="8" height="12" fill="#b8862f" />
          <ellipse cx="0" cy="-63" rx="10" ry="4" fill="#b8862f" />
        </motion.g>
        {['M-34-70-48-86', 'M0-80V-100', 'M34-70 48-86'].map((d, i) => (
          <motion.path
            key={d}
            d={d}
            strokeWidth="5"
            strokeLinecap="round"
            className="stroke-saffron"
            initial={{ pathLength: 0, opacity: 0 }}
            animate={{ pathLength: [0, 1, 1], opacity: [0, 1, 0] }}
            transition={{ duration: 0.9, delay: 1.35 + i * 0.04, repeat: 2, repeatDelay: 0.1 }}
          />
        ))}
      </g>
    </svg>
  );
}
