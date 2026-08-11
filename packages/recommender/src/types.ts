/**
 * Minimaalne retsepti-kuju, mida soovitaja vajab. Prisma `Recipe` sobib siia otse,
 * aga pakett ise ei sõltu andmebaasist — nii saab loogikat eraldi testida.
 */
export interface RecipeLike {
  id: string;
  title: string;
  difficulty?: string | null;
  cuisine?: string | null;
  mainIngredient?: string | null;
  /** JSON-array stringina, nt '["vegan"]' */
  lifestyleTags?: string | null;
  prepTimeMinutes?: number | null;
}

export type Weights = Record<string, number>;

export interface ScoredRecipe<T extends RecipeLike = RecipeLike> {
  recipe: T;
  score: number;
  features: string[];
}
