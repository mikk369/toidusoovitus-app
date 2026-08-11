import { NEUTRAL_WEIGHT, featuresOf } from './features.js';
import type { RecipeLike, Weights } from './types.js';

export const WEIGHT_STEP = 0.1;
export const MIN_WEIGHT = 0;
export const MAX_WEIGHT = 1;

export function clampWeight(value: number): number {
  return Math.min(MAX_WEIGHT, Math.max(MIN_WEIGHT, value));
}

export function weightOf(weights: Weights, feature: string): number {
  const value = weights[feature];
  return typeof value === 'number' && Number.isFinite(value) ? value : NEUTRAL_WEIGHT;
}

/**
 * Retsepti skoor = tema tunnuste kaalude keskmine (plaani p. 4.4).
 * Tunnusteta retsept saab neutraalse skoori, et ta ei kaoks pakkumisest ära.
 */
export function scoreFeatures(features: string[], weights: Weights): number {
  if (features.length === 0) return NEUTRAL_WEIGHT;
  const sum = features.reduce((acc, f) => acc + weightOf(weights, f), 0);
  return sum / features.length;
}

export function scoreRecipe(recipe: RecipeLike, weights: Weights): number {
  return scoreFeatures(featuresOf(recipe), weights);
}

/**
 * Hinnangu järel: meeldis → tunnuste kaal üles, ei meeldinud → alla.
 * Tagastab uue objekti (ei muuda sisendit).
 */
export function updateWeights(
  weights: Weights,
  features: string[],
  liked: boolean,
  step: number = WEIGHT_STEP,
): Weights {
  const next: Weights = { ...weights };
  const delta = liked ? step : -step;
  for (const feature of features) {
    next[feature] = clampWeight(weightOf(next, feature) + delta);
  }
  return next;
}

export function updateWeightsForRecipe(
  weights: Weights,
  recipe: RecipeLike,
  liked: boolean,
  step: number = WEIGHT_STEP,
): Weights {
  return updateWeights(weights, featuresOf(recipe), liked, step);
}

/** Tugevaimad eelistused ja vastumeelsused — profiilivaate jaoks. */
export function topPreferences(weights: Weights, limit = 5) {
  const entries = Object.entries(weights).filter(([, v]) => Number.isFinite(v));
  const sorted = [...entries].sort((a, b) => b[1] - a[1]);
  return {
    liked: sorted.filter(([, v]) => v > NEUTRAL_WEIGHT).slice(0, limit),
    disliked: sorted
      .filter(([, v]) => v < NEUTRAL_WEIGHT)
      .reverse()
      .slice(0, limit),
  };
}
