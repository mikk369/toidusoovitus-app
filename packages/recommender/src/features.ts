import type { RecipeLike } from './types.js';

/** Kaalusüsteemi neutraalne algväärtus (plaani p. 4.2). */
export const NEUTRAL_WEIGHT = 0.5;

/** Valmistusaja vahemikud — pidevast arvust tehakse diskreetne tunnus. */
export function prepTimeBucket(minutes: number | null | undefined): string | null {
  if (minutes == null || !Number.isFinite(minutes) || minutes <= 0) return null;
  if (minutes <= 20) return '0-20';
  if (minutes <= 40) return '21-40';
  if (minutes <= 60) return '41-60';
  return '60+';
}

function norm(value: string | null | undefined): string | null {
  const trimmed = value?.trim().toLowerCase();
  return trimmed ? trimmed : null;
}

function parseTags(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map((t) => String(t).trim().toLowerCase()).filter(Boolean) : [];
  } catch {
    return [];
  }
}

/**
 * Retsepti tunnuste võtmed kujul "tunnus:väärtus".
 * Just nende peal peetakse arvet `UserProfile.preferenceWeights`-is.
 */
export function featuresOf(recipe: RecipeLike): string[] {
  const features: string[] = [];

  const cuisine = norm(recipe.cuisine);
  if (cuisine) features.push(`cuisine:${cuisine}`);

  const main = norm(recipe.mainIngredient);
  if (main) features.push(`mainIngredient:${main}`);

  const difficulty = norm(recipe.difficulty);
  if (difficulty) features.push(`difficulty:${difficulty}`);

  const bucket = prepTimeBucket(recipe.prepTimeMinutes);
  if (bucket) features.push(`prepTime:${bucket}`);

  for (const tag of parseTags(recipe.lifestyleTags)) {
    features.push(`lifestyle:${tag}`);
  }

  return [...new Set(features)];
}

/** Inimloetav silt tunnuse võtmele (kasutajaliidese "miks see soovitus" jaoks). */
export function describeFeature(feature: string): string {
  const [kind, ...rest] = feature.split(':');
  const value = rest.join(':');
  const labels: Record<string, string> = {
    cuisine: 'Köök',
    mainIngredient: 'Põhikomponent',
    difficulty: 'Raskusaste',
    prepTime: 'Valmistusaeg (min)',
    lifestyle: 'Elustiil',
  };
  return `${labels[kind] ?? kind}: ${value}`;
}
