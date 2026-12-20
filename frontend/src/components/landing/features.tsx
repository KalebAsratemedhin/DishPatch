'use client';

import { motion } from 'motion/react';

const FEATURES = [
  {
    title: 'One board for every channel',
    body: 'Website, app, phone and partner orders in a single live queue, from accepted to out the door.',
  },
  {
    title: 'Couriers, handled',
    body: 'We hire, vet, train and schedule the riders. You never run a delivery team or chase a no-show.',
  },
  {
    title: 'Menus that keep up',
    body: 'Prices, prep times and opening hours in one place. Sold out of the tiramisu? It disappears in a tap.',
  },
  {
    title: 'Numbers worth reading',
    body: 'Order volume, delivery times, ratings and revenue, so you can staff for Friday before Friday.',
  },
  {
    title: 'One kitchen or a hundred',
    body: 'Branch-level control, roles for every team member, and reporting across all your locations.',
  },
];

export function Features() {
  return (
    <section id="features" className="scroll-mt-24 py-24 md:py-32">
      <div className="mx-auto grid max-w-6xl gap-12 px-5 lg:grid-cols-[0.8fr_1.2fr]">
        <div className="lg:sticky lg:top-32 lg:self-start">
          <h2 className="font-display text-4xl font-semibold tracking-tight text-espresso md:text-5xl">
            Everything between the pass and the doorbell
          </h2>
          <p className="mt-5 max-w-sm text-lg leading-relaxed text-espresso-soft">
            Order intake, kitchen timing and last-mile delivery, run as one system.
          </p>
        </div>

        <ol className="border-t border-espresso/10">
          {FEATURES.map((feature, index) => (
            <motion.li
              key={feature.title}
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-60px' }}
              transition={{ duration: 0.7, delay: index * 0.06, ease: [0.22, 1, 0.36, 1] }}
              className="group grid grid-cols-[3rem_1fr] gap-x-4 border-b border-espresso/10 py-8 md:grid-cols-[4rem_1fr_1.2fr]"
            >
              <span className="font-display text-lg text-tomato tabular-nums">0{index + 1}</span>
              <h3 className="font-display text-2xl font-semibold text-espresso transition-transform duration-300 group-hover:translate-x-1">
                {feature.title}
              </h3>
              <p className="col-start-2 mt-2 leading-relaxed text-espresso-soft md:col-start-3 md:mt-0">
                {feature.body}
              </p>
            </motion.li>
          ))}
        </ol>
      </div>
    </section>
  );
}
