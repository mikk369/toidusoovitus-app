export interface Recipe {
  id: string;
  sourceSite: string;
  sourceUrl: string;
  title: string;
  imageUrl: string | null;
  prepTimeMinutes: number | null;
  difficulty: string | null;
  mealType: string | null;
  cuisine: string | null;
  mainIngredient: string | null;
  lifestyleTags: string[];
  ingredients: string[];
  instructions: string | null;
}

export interface Reason {
  feature: string;
  label: string;
  weight: number;
}

export interface Recommendation {
  recipe: Recipe;
  score: number;
  explore: boolean;
  reasons: Reason[];
  rank?: number;
  poolSize?: number;
  day: string;
  alreadyRated: boolean;
}

export interface RatingEntry {
  id: string;
  liked: boolean;
  createdAt: string;
  recipe: Recipe;
}

export interface Profile {
  userId: string;
  stats: { recipes: number; ratings: number; likes: number; dislikes: number };
  weights: Record<string, number>;
  liked: Reason[];
  disliked: Reason[];
}

/** Seanss puudub või on aegunud — App näitab sisselogimisvormi. */
export class UnauthorizedError extends Error {}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const message = (body as { error?: string })?.error ?? `Päring ebaõnnestus (${response.status})`;
    if (response.status === 401) {
      // Seanss aegus keset kasutamist — App kuulab seda ja näitab uuesti vormi.
      window.dispatchEvent(new Event('toidu:unauthorized'));
      throw new UnauthorizedError(message);
    }
    throw new Error(message);
  }
  return body as T;
}

export const api = {
  me: () => request<{ userId: string }>('/api/me'),
  login: (password: string) =>
    request<{ userId: string }>('/api/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  logout: () => request<{ ok: true }>('/api/logout', { method: 'POST' }),
  recommendation: (refresh = false) =>
    request<Recommendation>(`/api/recommendation${refresh ? '?refresh=1' : ''}`),
  rate: (recipeId: string, liked: boolean) =>
    request<{ ok: true }>('/api/ratings', {
      method: 'POST',
      body: JSON.stringify({ recipeId, liked }),
    }),
  ratings: () => request<RatingEntry[]>('/api/ratings?limit=100'),
  profile: () => request<Profile>('/api/profile'),
  recipes: (search = '') =>
    request<Recipe[]>(`/api/recipes?limit=100&search=${encodeURIComponent(search)}`),
};
