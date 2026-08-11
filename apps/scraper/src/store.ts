import { prisma, stringifyJsonArray } from '@toidu/db';
import type { ParsedRecipe } from './types.js';

/**
 * Idempotentne salvestus `sourceUrl` unikaalse võtme peal (plaani p. 3.3):
 * olemasolev retsept uuendatakse, duplikaati ei teki.
 */
export async function upsertRecipe(recipe: ParsedRecipe): Promise<'created' | 'updated'> {
  const data = {
    sourceSite: recipe.sourceSite,
    title: recipe.title,
    imageUrl: recipe.imageUrl ?? null,
    prepTimeMinutes: recipe.prepTimeMinutes ?? null,
    difficulty: recipe.difficulty ?? null,
    mealType: recipe.mealType ?? null,
    cuisine: recipe.cuisine ?? null,
    mainIngredient: recipe.mainIngredient ?? null,
    lifestyleTags: stringifyJsonArray(recipe.lifestyleTags ?? null),
    ingredients: stringifyJsonArray(recipe.ingredients ?? null),
    instructions: recipe.instructions ?? null,
  };

  const existing = await prisma.recipe.findUnique({
    where: { sourceUrl: recipe.sourceUrl },
    select: { id: true },
  });

  await prisma.recipe.upsert({
    where: { sourceUrl: recipe.sourceUrl },
    create: { ...data, sourceUrl: recipe.sourceUrl },
    update: data,
  });

  return existing ? 'updated' : 'created';
}

export async function knownSourceUrls(sourceSite: string): Promise<Set<string>> {
  const rows = await prisma.recipe.findMany({ where: { sourceSite }, select: { sourceUrl: true } });
  return new Set(rows.map((r) => r.sourceUrl));
}
