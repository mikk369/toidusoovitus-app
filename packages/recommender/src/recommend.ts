import { featuresOf } from './features.js';
import { scoreFeatures } from './weights.js';
import type { RecipeLike, ScoredRecipe, Weights } from './types.js';

export interface RecommendOptions {
  /** Retseptid, mida hiljuti juba pakuti — jäetakse võimalusel vahele (plaani p. 4.5). */
  excludeIds?: Iterable<string>;
  /** Tõenäosus, et valik tehakse "avastamise" harust. Plaan: 15-20%. */
  exploreRate?: number;
  /** Kui suur osa parimatest moodustab "top" hulga, kust ekspluateerimisel valitakse. */
  topFraction?: number;
  /** Kõige väiksem top-hulga suurus, et väikese andmehulga korral valik ei jääks üheks retseptiks. */
  minTopSize?: number;
  /** Testitavuse jaoks süstitav juhuslikkus. */
  random?: () => number;
}

export interface Recommendation<T extends RecipeLike = RecipeLike> {
  recipe: T;
  score: number;
  features: string[];
  /** Kas valik tuli avastamise harust. */
  explore: boolean;
  /** Koht kogu edetabelis (1 = kõrgeim skoor). */
  rank: number;
  /** Mitu kandidaati üldse valikus oli (pärast hiljuti pakutute väljajätmist). */
  poolSize: number;
}

export const DEFAULT_EXPLORE_RATE = 0.175; // plaani "~15-20%" keskkoht
export const DEFAULT_TOP_FRACTION = 0.2; // "top 20%"

/** Kõik retseptid koos skoori ja tunnustega, kahanevas järjekorras. */
export function rankRecipes<T extends RecipeLike>(recipes: T[], weights: Weights): ScoredRecipe<T>[] {
  return recipes
    .map((recipe) => {
      const features = featuresOf(recipe);
      return { recipe, features, score: scoreFeatures(features, weights) };
    })
    .sort((a, b) => b.score - a.score || a.recipe.id.localeCompare(b.recipe.id));
}

function pick<T>(items: T[], random: () => number): T {
  return items[Math.floor(random() * items.length)] ?? items[items.length - 1];
}

/**
 * Päeva soovitus: ~80-85% ajast parimate seast, ülejäänud ajal juhuslikult
 * ülejäänute hulgast ("avastamine").
 */
export function recommend<T extends RecipeLike>(
  recipes: T[],
  weights: Weights,
  options: RecommendOptions = {},
): Recommendation<T> | null {
  const {
    excludeIds,
    exploreRate = DEFAULT_EXPLORE_RATE,
    topFraction = DEFAULT_TOP_FRACTION,
    minTopSize = 5,
    random = Math.random,
  } = options;

  if (recipes.length === 0) return null;

  const excluded = new Set(excludeIds ?? []);
  const available = recipes.filter((r) => !excluded.has(r.id));
  // Kui kõik on hiljuti pakutud, siis parem korrata kui mitte midagi näidata.
  const pool = available.length > 0 ? available : recipes;

  const ranked = rankRecipes(pool, weights);
  const topSize = Math.max(1, Math.min(ranked.length, Math.max(minTopSize, Math.ceil(ranked.length * topFraction))));
  const top = ranked.slice(0, topSize);
  const rest = ranked.slice(topSize);

  const wantsExplore = rest.length > 0 && random() < exploreRate;
  const chosen = wantsExplore ? pick(rest, random) : pick(top, random);
  const rank = ranked.indexOf(chosen) + 1;

  return {
    recipe: chosen.recipe,
    score: chosen.score,
    features: chosen.features,
    explore: wantsExplore,
    rank,
    poolSize: ranked.length,
  };
}
