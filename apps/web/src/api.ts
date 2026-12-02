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

export interface FavoriteEntry {
  id: string;
  createdAt: string;
  recipe: Recipe;
}

export interface Profile {
  userId: string;
  stats: { recipes: number; ratings: number; likes: number; dislikes: number };
  weights: Record<string, number>;
  liked: Reason[];
  disliked: Reason[];
  exploreRate: number;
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

export interface PopularEntry {
  recipe: Recipe;
  likes: number;
}

export interface MultiSuggestions {
  suggestions: Omit<Recommendation, 'day' | 'alreadyRated'>[];
  day: string;
}

export interface Stats {
  totalRated: number;
  likes: number;
  dislikes: number;
  totalRecipes: number;
  totalFavorites: number;
  favoriteCuisine: string | null;
  favoriteIngredient: string | null;
  longestStreak: number;
  activeDays: number;
  cuisineDistribution: { cuisine: string; count: number }[];
}

export interface PairStatus {
  sessionId: string;
  status: 'waiting' | 'active' | 'done';
  code: string;
  totalRecipes: number;
  user1Swiped: number;
  user2Swiped: number;
  isUser1: boolean;
  matches: Recipe[];
}

export interface PairRecipes {
  sessionId: string;
  status: string;
  recipes: Recipe[];
  swipedIds: string[];
}

export const api = {
  me: () => request<{ userId: string }>('/api/me'),
  login: (username: string, password: string) =>
    request<{ userId: string }>('/api/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  logout: () => request<{ ok: true }>('/api/logout', { method: 'POST' }),
  recommendation: (refresh = false) =>
    request<Recommendation>(`/api/recommendation${refresh ? '?refresh=1' : ''}`),
  recommendations: (count: number) =>
    request<MultiSuggestions>(`/api/recommendation?count=${count}`),
  rate: (recipeId: string, liked: boolean) =>
    request<{ ok: true }>('/api/ratings', {
      method: 'POST',
      body: JSON.stringify({ recipeId, liked }),
    }),
  ratings: () => request<RatingEntry[]>('/api/ratings?limit=100'),
  profile: () => request<Profile>('/api/profile'),
  recipe: (id: string) => request<Recipe>(`/api/recipes/${id}`),
  recipes: (search = '') =>
    request<Recipe[]>(`/api/recipes?limit=100&search=${encodeURIComponent(search)}`),
  popular: () => request<{ recipes: PopularEntry[] }>('/api/recipes/popular'),
  discover: () => request<Recommendation>('/api/recipes/discover'),
  favoriteIds: () => request<string[]>('/api/favorites/ids'),
  favorites: () => request<FavoriteEntry[]>('/api/favorites'),
  addFavorite: (recipeId: string) =>
    request<{ ok: true; favorited: true }>('/api/favorites', {
      method: 'POST',
      body: JSON.stringify({ recipeId }),
    }),
  removeFavorite: (recipeId: string) =>
    request<{ ok: true; favorited: false }>('/api/favorites', {
      method: 'DELETE',
      body: JSON.stringify({ recipeId }),
    }),
  updateProfile: (data: { exploreRate: number }) =>
    request<{ ok: true; exploreRate: number }>('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  stats: () => request<Stats>('/api/stats'),
  randomRecipes: (count = 8) => request<Recipe[]>(`/api/recipes/random?count=${count}`),
  pairCreate: () =>
    request<{ sessionId: string; code: string }>('/api/pair', { method: 'POST' }),
  pairJoin: (code: string) =>
    request<{ sessionId: string }>('/api/pair/join', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),
  pairRecipes: (id: string) => request<PairRecipes>(`/api/pair/${id}/recipes`),
  pairSwipe: (id: string, recipeId: string, liked: boolean) =>
    request<{ ok: true }>(`/api/pair/${id}/swipe`, {
      method: 'POST',
      body: JSON.stringify({ recipeId, liked }),
    }),
  pairStatus: (id: string) => request<PairStatus>(`/api/pair/${id}/status`),
};
