import type { DispatchSettings } from '@dishpatch/contracts';

export interface ScoreInput {
  /** Travel time to the restaurant; null without a known location. */
  etaSeconds: number | null;
  /** When the courier would get there. */
  arrival: Date | null;
  readyAt: Date;
  /** Deliveries finished in the last few hours. */
  recentDeliveries: number;
  rating: number | null;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/**
 * 0–1, higher is better: a weighted mix of closeness, arriving when the food is ready, spreading
 * work, and rating. Weights come from the dispatch settings (ops can tune them).
 */
export function scoreCandidate(input: ScoreInput, weights: DispatchSettings['weights']): number {
  const eta = input.etaSeconds === null ? 0 : 1 - clamp01(input.etaSeconds / (30 * 60));
  let readiness = 0.3;
  if (input.arrival) {
    const minutes = (input.arrival.getTime() - input.readyAt.getTime()) / 60_000;
    // Late food is worse than a courier waiting a little.
    readiness = 1 - clamp01(minutes >= 0 ? minutes / 15 : -minutes / 30);
  }
  const workload = 1 - clamp01(input.recentDeliveries / 6);
  const rating = input.rating === null ? 0.7 : clamp01((input.rating - 1) / 4);
  const total = weights.eta + weights.readiness + weights.workload + weights.rating;
  if (total === 0) return eta;
  const score =
    (weights.eta * eta +
      weights.readiness * readiness +
      weights.workload * workload +
      weights.rating * rating) /
    total;
  return Math.round(score * 1000) / 1000;
}
