'use client';

import { ArrowRight } from 'lucide-react';
import { motion } from 'motion/react';
import Link from 'next/link';
import { PizzaPass } from './pizza-pass';

const EASE = [0.22, 1, 0.36, 1] as const;
const HEADLINE = ['From', 'kitchen', 'to', 'doorstep,'];

export function Hero() {
  return (
    <section className="relative flex min-h-svh items-center overflow-hidden pt-32 pb-20 md:pt-36 md:pb-24">
      <div className="mx-auto grid w-full max-w-6xl items-center gap-14 px-5 lg:grid-cols-[1.05fr_1fr]">
        <div data-hero-text>
          <h1 className="font-display text-5xl leading-[1.02] font-semibold tracking-tight text-espresso sm:text-6xl lg:text-7xl">
            {HEADLINE.map((word, index) => (
              <motion.span
                key={word}
                initial={{ opacity: 0, y: 40, rotate: 4 }}
                animate={{ opacity: 1, y: 0, rotate: 0 }}
                transition={{ duration: 0.8, delay: 0.1 + index * 0.08, ease: EASE }}
                className="mr-[0.22em] inline-block"
              >
                {word}
              </motion.span>
            ))}
            <motion.span
              initial={{ opacity: 0, y: 40, rotate: 4 }}
              animate={{ opacity: 1, y: 0, rotate: 0 }}
              transition={{ duration: 0.8, delay: 0.45, ease: EASE }}
              className="inline-block text-tomato italic"
            >
              handled.
            </motion.span>
          </h1>

          <motion.p
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 0.6, ease: EASE }}
            className="mt-8 max-w-lg text-lg leading-relaxed text-espresso-soft"
          >
            Dishpatch runs delivery for cafés and restaurants: every order in one place, our own
            couriers on the road, and a pickup timed to the minute your food is ready.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 0.75, ease: EASE }}
            className="mt-10 flex flex-wrap items-center gap-5"
          >
            <Link
              href="/sign-up"
              className="group inline-flex items-center gap-2 rounded-full bg-tomato px-7 py-3.5 font-semibold text-white transition-colors hover:bg-tomato-deep"
            >
              Start delivering
              <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
            </Link>
            <a
              href="#journey"
              className="font-semibold text-espresso underline decoration-espresso/25 decoration-2 underline-offset-[6px] transition-colors hover:decoration-tomato"
            >
              Follow an order
            </a>
          </motion.div>
        </div>

        <PizzaPass />
      </div>
    </section>
  );
}
