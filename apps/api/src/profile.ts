import { prisma, parseWeights } from '@toidu/db';
import type { Weights } from '@toidu/recommender';

export const DEFAULT_USER_ID = 'default-user';

export async function loadWeights(userId: string): Promise<Weights> {
  const profile = await prisma.userProfile.findUnique({ where: { userId } });
  return parseWeights(profile?.preferenceWeights);
}

export async function saveWeights(userId: string, weights: Weights): Promise<void> {
  const preferenceWeights = JSON.stringify(weights);
  await prisma.userProfile.upsert({
    where: { userId },
    create: { userId, preferenceWeights },
    update: { preferenceWeights },
  });
}

/** Kohaliku päeva võti YYYY-MM-DD (mitte UTC, et "täna" tähendaks kasutaja päeva). */
export function todayKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
