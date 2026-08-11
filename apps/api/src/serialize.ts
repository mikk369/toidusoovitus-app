import { parseJsonArray, type Recipe } from '@toidu/db';

/** Andmebaasi kuju → API kuju (JSON-stringid lahti parsitud). */
export function serializeRecipe(recipe: Recipe) {
  return {
    id: recipe.id,
    sourceSite: recipe.sourceSite,
    sourceUrl: recipe.sourceUrl,
    title: recipe.title,
    imageUrl: recipe.imageUrl,
    prepTimeMinutes: recipe.prepTimeMinutes,
    difficulty: recipe.difficulty,
    mealType: recipe.mealType,
    cuisine: recipe.cuisine,
    mainIngredient: recipe.mainIngredient,
    lifestyleTags: parseJsonArray(recipe.lifestyleTags),
    ingredients: parseJsonArray(recipe.ingredients),
    instructions: recipe.instructions,
  };
}

export type SerializedRecipe = ReturnType<typeof serializeRecipe>;
