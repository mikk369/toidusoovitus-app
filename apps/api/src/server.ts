/**
 * Väike lokaalne API frontendi ja andmebaasi vahel (plaani p. 7.9).
 * Prisma ei saa brauseris joosta, seega käib React siit läbi.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { prisma, databaseFile } from '@toidu/db';
import {
  describeFeature,
  featuresOf,
  recommend,
  scoreRecipe,
  topPreferences,
  updateWeightsForRecipe,
} from '@toidu/recommender';
import { loadWeights, loadExploreRate, saveWeights, saveExploreRate, todayKey } from './profile.js';
import {
  checkCredentials,
  clearFailures,
  clearSessionCookie,
  recordFailure,
  requireAuth,
  sessionUser,
  setSessionCookie,
  tooManyAttempts,
} from './auth.js';
import { serializeRecipe } from './serialize.js';

const app = express();
const PORT = Number(process.env.PORT ?? 3001);

/** Mitme päeva jooksul ei korrata juba pakutud retsepti (plaani p. 4.5). */
const NO_REPEAT_DAYS = 14;

/**
 * Päeva soovitus on õhtusöök, seega magustoidud, joogid ja suupisted jäävad
 * vaikimisi välja. Tundmatu toidukorraga (null) retseptid jäävad sisse, et
 * mitte kaotada neid, mille silte allikas ei avaldanud.
 * Ülekirjutatav: `?mealType=magustoit` või `?all=1`.
 */
const NON_DINNER_MEAL_TYPES = ['magustoit', 'jook', 'suupiste'];

/**
 * Serveris on ees Apache (mod_proxy), seega iga päring paistaks tulevat
 * aadressilt 127.0.0.1 ja sisselogimiskatsete piirang kehtiks kõigi peale
 * korraga. `loopback` tähendab: usalda `X-Forwarded-For`-i ainult siis, kui
 * päring tuli loopback-aadressilt, st meie enda proxy'lt.
 */
app.set('trust proxy', process.env.TRUST_PROXY ?? 'loopback');

app.use(express.json());

/**
 * Kasutaja tuleb ainult allkirjastatud seansiküpsisest — päringu parameetrit
 * ei usaldata, muidu saaks igaüks `?userId=` kaudu võõra profiili alla kirjutada.
 */
const userIdOf = (req: express.Request): string => req.userId!;

const asyncRoute =
  (handler: (req: express.Request, res: express.Response) => Promise<unknown>): express.RequestHandler =>
  (req, res, next) => {
    handler(req, res).catch(next);
  };

/* ----------------------------------------------------------- sisselogimine */

/** Kas seanss kehtib? Frontend küsib seda käivitusel. */
app.get('/api/me', (req, res) => {
  const userId = sessionUser(req);
  if (!userId) return res.status(401).json({ error: 'Sisselogimine on vajalik' });
  res.json({ userId });
});

app.post('/api/login', asyncRoute(async (req, res) => {
  const ip = req.ip ?? 'unknown';
  if (tooManyAttempts(ip)) {
    return res.status(429).json({ error: 'Liiga palju katseid. Proovi 15 minuti pärast uuesti.' });
  }

  const { username, password } = req.body ?? {};
  if (typeof username !== 'string' || !username || typeof password !== 'string' || !password) {
    return res.status(400).json({ error: 'Kasutajanimi ja parool on vajalikud' });
  }

  const userId = await checkCredentials(username, password);
  if (!userId) {
    recordFailure(ip);
    return res.status(401).json({ error: 'Vale kasutajanimi või parool' });
  }

  clearFailures(ip);
  setSessionCookie(res, userId);
  res.json({ userId });
}));

app.post('/api/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

/** Siit edasi on kõik lukus — /api/me ja /api/login said end enne registreeritud. */
app.use('/api', requireAuth);

/* ------------------------------------------------------------------ sisu */

app.get('/api/health', asyncRoute(async (_req, res) => {
  const recipes = await prisma.recipe.count();
  res.json({ ok: true, recipes, database: databaseFile });
}));

/**
 * Päeva soovitus. Sama päeva jooksul tagastatakse sama retsept,
 * kuni kasutaja seda hindab või küsib `?refresh=1`-ga uut.
 *
 * A6: `?count=N` (max 5) tagastab mitu soovitust korraga.
 *     count=1 (vaikimisi) säilitab tagasiühilduvuse — üksik objekt.
 *     count>1 tagastab `{ suggestions: [...] }`.
 */
app.get('/api/recommendation', asyncRoute(async (req, res) => {
  const userId = userIdOf(req);
  const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
  const mealType = typeof req.query.mealType === 'string' ? req.query.mealType : undefined;
  const rawCount = Math.floor(Number(req.query.count) || 1);
  const count = Math.max(1, Math.min(5, rawCount));
  const day = todayKey();

  /* --- Üksik soovitus (tagasiühilduv) --- */
  if (count === 1) {
    if (!refresh) {
      const existing = await prisma.suggestion.findUnique({
        where: { userId_day: { userId, day } },
        include: { recipe: true },
      });
      if (existing) {
        const rating = await prisma.rating.findFirst({
          where: { userId, recipeId: existing.recipeId },
          orderBy: { createdAt: 'desc' },
        });
        if (!rating) {
          const weights = await loadWeights(userId);
          return res.json({
            ...buildPayload(existing.recipe, weights, existing.explore),
            day,
            alreadyRated: false,
          });
        }
      }
    }

    const weights = await loadWeights(userId);
    const exploreRate = await loadExploreRate(userId);

    const since = new Date(Date.now() - NO_REPEAT_DAYS * 24 * 60 * 60 * 1000);
    const recent = await prisma.suggestion.findMany({
      where: { userId, createdAt: { gte: since } },
      select: { recipeId: true },
    });
    const rated = await prisma.rating.findMany({ where: { userId }, select: { recipeId: true } });
    const excludeIds = new Set([...recent.map((r) => r.recipeId), ...rated.map((r) => r.recipeId)]);

    const includeAll = req.query.all === '1' || req.query.all === 'true';
    const recipes = await prisma.recipe.findMany({
      where: mealType
        ? { mealType }
        : includeAll
          ? undefined
          : { OR: [{ mealType: null }, { mealType: { notIn: NON_DINNER_MEAL_TYPES } }] },
    });

    const result = recommend(recipes, weights, { excludeIds, exploreRate });
    if (!result) {
      return res.status(404).json({
        error: 'Andmebaasis pole ühtegi retsepti. Käivita esmalt scraper: npm run scrape -- --site=rimi --category=ohtusook',
      });
    }

    await prisma.suggestion.upsert({
      where: { userId_day: { userId, day } },
      create: { userId, day, recipeId: result.recipe.id, explore: result.explore },
      update: { recipeId: result.recipe.id, explore: result.explore },
    });

    return res.json({
      ...buildPayload(result.recipe, weights, result.explore),
      rank: result.rank,
      poolSize: result.poolSize,
      day,
      alreadyRated: false,
    });
  }

  /* --- Mitu soovitust (A6) --- */
  const weights = await loadWeights(userId);
  const exploreRate = await loadExploreRate(userId);

  const since = new Date(Date.now() - NO_REPEAT_DAYS * 24 * 60 * 60 * 1000);
  const recent = await prisma.suggestion.findMany({
    where: { userId, createdAt: { gte: since } },
    select: { recipeId: true },
  });
  const rated = await prisma.rating.findMany({ where: { userId }, select: { recipeId: true } });
  const excludeIds = new Set([...recent.map((r) => r.recipeId), ...rated.map((r) => r.recipeId)]);

  const includeAll = req.query.all === '1' || req.query.all === 'true';
  const recipes = await prisma.recipe.findMany({
    where: mealType
      ? { mealType }
      : includeAll
        ? undefined
        : { OR: [{ mealType: null }, { mealType: { notIn: NON_DINNER_MEAL_TYPES } }] },
  });

  const suggestions = [];
  for (let i = 0; i < count; i++) {
    const result = recommend(recipes, weights, { excludeIds, exploreRate });
    if (!result) break;
    excludeIds.add(result.recipe.id);
    suggestions.push({
      ...buildPayload(result.recipe, weights, result.explore),
      rank: result.rank,
      poolSize: result.poolSize,
    });
  }

  if (suggestions.length === 0) {
    return res.status(404).json({
      error: 'Andmebaasis pole ühtegi retsepti. Käivita esmalt scraper: npm run scrape -- --site=rimi --category=ohtusook',
    });
  }

  res.json({ suggestions, day });
}));

function buildPayload(recipe: Parameters<typeof serializeRecipe>[0], weights: Record<string, number>, explore: boolean) {
  const features = featuresOf(recipe);
  return {
    recipe: serializeRecipe(recipe),
    score: scoreRecipe(recipe, weights),
    explore,
    reasons: features.map((feature) => ({
      feature,
      label: describeFeature(feature),
      weight: weights[feature] ?? 0.5,
    })),
  };
}

/** Hinnang: salvesta ja uuenda kaalusid (plaani p. 4.3). */
app.post('/api/ratings', asyncRoute(async (req, res) => {
  const userId = userIdOf(req);
  const { recipeId, liked } = req.body ?? {};

  if (typeof recipeId !== 'string' || typeof liked !== 'boolean') {
    return res.status(400).json({ error: 'Oodatud kuju: { recipeId: string, liked: boolean }' });
  }

  const recipe = await prisma.recipe.findUnique({ where: { id: recipeId } });
  if (!recipe) return res.status(404).json({ error: 'Retsepti ei leitud' });

  await prisma.rating.create({ data: { recipeId, userId, liked } });

  const weights = await loadWeights(userId);
  const updated = updateWeightsForRecipe(weights, recipe, liked);
  await saveWeights(userId, updated);

  res.json({
    ok: true,
    liked,
    changedFeatures: featuresOf(recipe).map((feature) => ({
      feature,
      label: describeFeature(feature),
      before: weights[feature] ?? 0.5,
      after: updated[feature],
    })),
  });
}));

/** Hinnangute ajalugu. */
app.get('/api/ratings', asyncRoute(async (req, res) => {
  const userId = userIdOf(req);
  const take = Math.min(Number(req.query.limit) || 50, 200);
  const ratings = await prisma.rating.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take,
    include: { recipe: true },
  });
  res.json(
    ratings.map((rating) => ({
      id: rating.id,
      liked: rating.liked,
      createdAt: rating.createdAt,
      recipe: serializeRecipe(rating.recipe),
    })),
  );
}));

/** Profiil: õpitud kaalud + statistika. */
app.get('/api/profile', asyncRoute(async (req, res) => {
  const userId = userIdOf(req);
  const weights = await loadWeights(userId);
  const exploreRate = await loadExploreRate(userId);
  const [recipes, ratings, likes] = await Promise.all([
    prisma.recipe.count(),
    prisma.rating.count({ where: { userId } }),
    prisma.rating.count({ where: { userId, liked: true } }),
  ]);
  const { liked, disliked } = topPreferences(weights, 8);

  res.json({
    userId,
    exploreRate,
    stats: { recipes, ratings, likes, dislikes: ratings - likes },
    weights,
    liked: liked.map(([feature, weight]) => ({ feature, label: describeFeature(feature), weight })),
    disliked: disliked.map(([feature, weight]) => ({ feature, label: describeFeature(feature), weight })),
  });
}));

/** Profiili uuendamine (nt exploreRate liugur). */
app.patch('/api/profile', asyncRoute(async (req, res) => {
  const userId = userIdOf(req);
  const { exploreRate } = req.body ?? {};
  if (typeof exploreRate !== 'number' || exploreRate < 0 || exploreRate > 1) {
    return res.status(400).json({ error: 'exploreRate peab olema arv vahemikus 0–1' });
  }
  await saveExploreRate(userId, exploreRate);
  res.json({ ok: true, exploreRate });
}));

/* ----------------------------------------- E1: statistika dashboard */

/** Kasutaja detailne statistika. */
app.get('/api/stats', asyncRoute(async (req, res) => {
  const userId = userIdOf(req);

  const ratings = await prisma.rating.findMany({
    where: { userId },
    orderBy: { createdAt: 'asc' },
    include: { recipe: true },
  });

  const totalRated = ratings.length;
  const likes = ratings.filter((r) => r.liked).length;
  const dislikes = totalRated - likes;

  // Favorite cuisine
  const cuisineCounts = new Map<string, number>();
  for (const r of ratings) {
    if (r.liked && r.recipe.cuisine) {
      cuisineCounts.set(r.recipe.cuisine, (cuisineCounts.get(r.recipe.cuisine) ?? 0) + 1);
    }
  }
  const favoriteCuisine = [...cuisineCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  // Favorite ingredient
  const ingredientCounts = new Map<string, number>();
  for (const r of ratings) {
    if (r.liked && r.recipe.mainIngredient) {
      ingredientCounts.set(r.recipe.mainIngredient, (ingredientCounts.get(r.recipe.mainIngredient) ?? 0) + 1);
    }
  }
  const favoriteIngredient = [...ingredientCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  // Longest like streak
  let currentStreak = 0;
  let longestStreak = 0;
  for (const r of ratings) {
    if (r.liked) {
      currentStreak++;
      longestStreak = Math.max(longestStreak, currentStreak);
    } else {
      currentStreak = 0;
    }
  }

  // Unique days with ratings (activity days)
  const activeDays = new Set(
    ratings.map((r) => new Date(r.createdAt).toISOString().slice(0, 10))
  ).size;

  // Cuisine distribution (for chart)
  const cuisineDistribution = [...cuisineCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([cuisine, count]) => ({ cuisine, count }));

  const totalRecipes = await prisma.recipe.count();
  const totalFavorites = await prisma.favorite.count({ where: { userId } });

  res.json({
    totalRated,
    likes,
    dislikes,
    totalRecipes,
    totalFavorites,
    favoriteCuisine,
    favoriteIngredient,
    longestStreak,
    activeDays,
    cuisineDistribution,
  });
}));

/** Kõik retseptid (sirvimiseks), soovi korral otsinguga. */
app.get('/api/recipes', asyncRoute(async (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const take = Math.min(Number(req.query.limit) || 60, 300);
  const recipes = await prisma.recipe.findMany({
    where: search ? { title: { contains: search } } : undefined,
    orderBy: { title: 'asc' },
    take,
  });
  res.json(recipes.map(serializeRecipe));
}));

/* ----------------------------------------- A1: populaarsed retseptid */

/** Kõige rohkem meeldinud retseptid kõigi kasutajate peale kokku. */
app.get('/api/recipes/popular', asyncRoute(async (_req, res) => {
  const ratings = await prisma.rating.findMany({
    where: { liked: true },
    select: { recipeId: true },
  });

  // Loe kokku iga retsepti meeldimised
  const counts = new Map<string, number>();
  for (const r of ratings) {
    counts.set(r.recipeId, (counts.get(r.recipeId) ?? 0) + 1);
  }

  // Sorteeri ja võta top 10
  const top = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);

  if (top.length === 0) {
    return res.json({ recipes: [] });
  }

  const recipeIds = top.map(([id]) => id);
  const recipes = await prisma.recipe.findMany({
    where: { id: { in: recipeIds } },
  });

  const recipeMap = new Map(recipes.map((r) => [r.id, r]));
  const result = top
    .filter(([id]) => recipeMap.has(id))
    .map(([id, likes]) => ({
      recipe: serializeRecipe(recipeMap.get(id)!),
      likes,
    }));

  res.json({ recipes: result });
}));

/* ----------------------------------------- A2: avasta uut */

/** Retseptid köökidest/koostisosadest, mida kasutaja pole veel proovinud. */
app.get('/api/recipes/discover', asyncRoute(async (req, res) => {
  const userId = userIdOf(req);

  // Kasutaja hinnatud retseptide köögid ja põhikoostisosad
  const userRatings = await prisma.rating.findMany({
    where: { userId },
    select: { recipeId: true },
  });
  const ratedIds = new Set(userRatings.map((r) => r.recipeId));

  if (ratedIds.size === 0) {
    // Kasutaja pole veel midagi hinnanud -- anna lihtsalt juhuslik retsept
    const count = await prisma.recipe.count();
    if (count === 0) {
      return res.status(404).json({ error: 'Andmebaasis pole retsepte' });
    }
    const skip = Math.floor(Math.random() * count);
    const [recipe] = await prisma.recipe.findMany({ take: 1, skip });
    const weights = await loadWeights(userId);
    return res.json({
      ...buildPayload(recipe, weights, true),
      day: todayKey(),
      alreadyRated: false,
    });
  }

  const ratedRecipes = await prisma.recipe.findMany({
    where: { id: { in: [...ratedIds] } },
    select: { cuisine: true, mainIngredient: true },
  });

  const knownCuisines = new Set<string>();
  const knownIngredients = new Set<string>();
  for (const r of ratedRecipes) {
    if (r.cuisine) knownCuisines.add(r.cuisine);
    if (r.mainIngredient) knownIngredients.add(r.mainIngredient);
  }

  // Hiljuti pakutud retseptide välistamine
  const since = new Date(Date.now() - NO_REPEAT_DAYS * 24 * 60 * 60 * 1000);
  const recentSuggestions = await prisma.suggestion.findMany({
    where: { userId, createdAt: { gte: since } },
    select: { recipeId: true },
  });
  const recentIds = new Set(recentSuggestions.map((r) => r.recipeId));

  // Leia retseptid tundmatutest köökidest VÕI tundmatutest koostisosadest
  const allRecipes = await prisma.recipe.findMany();
  const candidates = allRecipes.filter((r) => {
    if (ratedIds.has(r.id) || recentIds.has(r.id)) return false;
    const unknownCuisine = r.cuisine != null && !knownCuisines.has(r.cuisine);
    const unknownIngredient = r.mainIngredient != null && !knownIngredients.has(r.mainIngredient);
    return unknownCuisine || unknownIngredient;
  });

  if (candidates.length === 0) {
    return res.status(404).json({ error: 'Koik koogid ja koostisosad on juba proovitud!' });
  }

  const recipe = candidates[Math.floor(Math.random() * candidates.length)];
  const weights = await loadWeights(userId);

  res.json({
    ...buildPayload(recipe, weights, true),
    day: todayKey(),
    alreadyRated: false,
  });
}));

/* ----------------------------------------- E2: spin the wheel */

/** Juhuslikud retseptid (nt rattamängu jaoks). */
app.get('/api/recipes/random', asyncRoute(async (req, res) => {
  const count = Math.max(1, Math.min(12, Math.floor(Number(req.query.count) || 8)));
  const total = await prisma.recipe.count();
  if (total === 0) return res.json([]);

  // Pick random offsets
  const offsets = new Set<number>();
  while (offsets.size < Math.min(count, total)) {
    offsets.add(Math.floor(Math.random() * total));
  }

  const recipes = await Promise.all(
    [...offsets].map((skip) => prisma.recipe.findMany({ take: 1, skip }))
  );

  res.json(recipes.flat().map(serializeRecipe));
}));

app.get('/api/recipes/:id', asyncRoute(async (req, res) => {
  const recipe = await prisma.recipe.findUnique({ where: { id: req.params.id } });
  if (!recipe) return res.status(404).json({ error: 'Retsepti ei leitud' });
  res.json(serializeRecipe(recipe));
}));

/* ----------------------------------------- C2: lemmikud (favorites) */

/** Lemmikute retsepti-ID-d (südameikoonide oleku jaoks). */
app.get('/api/favorites/ids', asyncRoute(async (req, res) => {
  const userId = userIdOf(req);
  const favorites = await prisma.favorite.findMany({
    where: { userId },
    select: { recipeId: true },
  });
  res.json(favorites.map((f) => f.recipeId));
}));

/** Kasutaja lemmikrtseptid, uuemad ees. */
app.get('/api/favorites', asyncRoute(async (req, res) => {
  const userId = userIdOf(req);
  const favorites = await prisma.favorite.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    include: { recipe: true },
  });
  res.json(favorites.map((f) => ({
    id: f.id,
    createdAt: f.createdAt,
    recipe: serializeRecipe(f.recipe),
  })));
}));

/** Lisa retsept lemmikutesse. */
app.post('/api/favorites', asyncRoute(async (req, res) => {
  const userId = userIdOf(req);
  const { recipeId } = req.body ?? {};
  if (typeof recipeId !== 'string') {
    return res.status(400).json({ error: 'recipeId on vajalik' });
  }
  const recipe = await prisma.recipe.findUnique({ where: { id: recipeId } });
  if (!recipe) return res.status(404).json({ error: 'Retsepti ei leitud' });

  const existing = await prisma.favorite.findUnique({
    where: { userId_recipeId: { userId, recipeId } },
  });
  if (existing) return res.json({ ok: true, favorited: true });

  await prisma.favorite.create({ data: { userId, recipeId } });
  res.json({ ok: true, favorited: true });
}));

/** Eemalda retsept lemmikutest. */
app.delete('/api/favorites', asyncRoute(async (req, res) => {
  const userId = userIdOf(req);
  const { recipeId } = req.body ?? {};
  if (typeof recipeId !== 'string') {
    return res.status(400).json({ error: 'recipeId on vajalik' });
  }
  await prisma.favorite.deleteMany({ where: { userId, recipeId } });
  res.json({ ok: true, favorited: false });
}));

/* -------------------------------- Phase 6: Partner Swipe (SomeYum-style) */

/** Loo uus paarisseanss. */
app.post('/api/pair', asyncRoute(async (req, res) => {
  const userId = userIdOf(req);

  // Generate unique 6-digit code
  let code: string;
  do {
    code = String(Math.floor(100000 + Math.random() * 900000));
  } while (await prisma.pairSession.findUnique({ where: { code } }));

  // Pick ~20 random recipes for the session
  const total = await prisma.recipe.count();
  const count = Math.min(20, total);
  const offsets = new Set<number>();
  while (offsets.size < count) {
    offsets.add(Math.floor(Math.random() * total));
  }
  const recipes = await Promise.all(
    [...offsets].map((skip) => prisma.recipe.findMany({ take: 1, skip }))
  );
  const recipeIds = recipes.flat().map((r) => r.id);

  const session = await prisma.pairSession.create({
    data: {
      code,
      user1Id: userId,
      recipeIds: JSON.stringify(recipeIds),
    },
  });

  res.json({ sessionId: session.id, code });
}));

/** Liitu olemasoleva seansiga koodi abil. */
app.post('/api/pair/join', asyncRoute(async (req, res) => {
  const userId = userIdOf(req);
  const { code } = req.body ?? {};
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: 'Sisesta 6-kohaline kood' });
  }

  const session = await prisma.pairSession.findUnique({ where: { code } });
  if (!session) return res.status(404).json({ error: 'Seansi ei leitud' });
  if (session.status !== 'waiting') return res.status(400).json({ error: 'See seanss on juba käimas või lõppenud' });
  if (session.user1Id === userId) return res.status(400).json({ error: 'Sa ei saa iseendaga liituda' });

  await prisma.pairSession.update({
    where: { id: session.id },
    data: { user2Id: userId, status: 'active' },
  });

  res.json({ sessionId: session.id });
}));

/** Seansi retseptid swipe'imiseks. */
app.get('/api/pair/:id/recipes', asyncRoute(async (req, res) => {
  const userId = userIdOf(req);
  const session = await prisma.pairSession.findUnique({ where: { id: req.params.id } });
  if (!session) return res.status(404).json({ error: 'Seansi ei leitud' });
  if (session.user1Id !== userId && session.user2Id !== userId) {
    return res.status(403).json({ error: 'Sul pole ligipääsu' });
  }

  const recipeIds: string[] = JSON.parse(session.recipeIds);
  const recipes = await prisma.recipe.findMany({
    where: { id: { in: recipeIds } },
  });

  // Which recipes has this user already swiped?
  const swiped = await prisma.pairSwipe.findMany({
    where: { sessionId: session.id, userId },
    select: { recipeId: true },
  });
  const swipedIds = new Set(swiped.map((s) => s.recipeId));

  res.json({
    sessionId: session.id,
    status: session.status,
    recipes: recipes.map(serializeRecipe),
    swipedIds: [...swipedIds],
  });
}));

/** Salvesta swipe. */
app.post('/api/pair/:id/swipe', asyncRoute(async (req, res) => {
  const userId = userIdOf(req);
  const session = await prisma.pairSession.findUnique({ where: { id: req.params.id } });
  if (!session) return res.status(404).json({ error: 'Seansi ei leitud' });
  if (session.user1Id !== userId && session.user2Id !== userId) {
    return res.status(403).json({ error: 'Sul pole ligipääsu' });
  }
  if (session.status !== 'active') return res.status(400).json({ error: 'Seanss pole aktiivne' });

  const { recipeId, liked } = req.body ?? {};
  if (typeof recipeId !== 'string' || typeof liked !== 'boolean') {
    return res.status(400).json({ error: 'recipeId ja liked on vajalikud' });
  }

  await prisma.pairSwipe.upsert({
    where: { sessionId_userId_recipeId: { sessionId: session.id, userId, recipeId } },
    create: { sessionId: session.id, userId, recipeId, liked },
    update: { liked },
  });

  res.json({ ok: true });
}));

/** Seansi olek ja kokkulangevused (matches). */
app.get('/api/pair/:id/status', asyncRoute(async (req, res) => {
  const userId = userIdOf(req);
  const session = await prisma.pairSession.findUnique({ where: { id: req.params.id } });
  if (!session) return res.status(404).json({ error: 'Seansi ei leitud' });
  if (session.user1Id !== userId && session.user2Id !== userId) {
    return res.status(403).json({ error: 'Sul pole ligipääsu' });
  }

  const recipeIds: string[] = JSON.parse(session.recipeIds);
  const allSwipes = await prisma.pairSwipe.findMany({
    where: { sessionId: session.id },
  });

  // Count how many each user has swiped
  const user1Swiped = allSwipes.filter((s) => s.userId === session.user1Id).length;
  const user2Swiped = allSwipes.filter((s) => s.userId === session.user2Id).length;

  // Find matches: both users liked the same recipe
  const user1Likes = new Set(
    allSwipes.filter((s) => s.userId === session.user1Id && s.liked).map((s) => s.recipeId)
  );
  const user2Likes = new Set(
    allSwipes.filter((s) => s.userId === session.user2Id && s.liked).map((s) => s.recipeId)
  );
  const matchIds = [...user1Likes].filter((id) => user2Likes.has(id));

  // Check if both are done (swiped all recipes)
  const bothDone = user1Swiped >= recipeIds.length && user2Swiped >= recipeIds.length;
  if (bothDone && session.status === 'active') {
    await prisma.pairSession.update({ where: { id: session.id }, data: { status: 'done' } });
  }

  // Fetch matched recipes
  const matchRecipes = matchIds.length > 0
    ? await prisma.recipe.findMany({ where: { id: { in: matchIds } } })
    : [];

  res.json({
    sessionId: session.id,
    status: bothDone ? 'done' : session.status,
    code: session.code,
    totalRecipes: recipeIds.length,
    user1Swiped,
    user2Swiped,
    isUser1: userId === session.user1Id,
    matches: matchRecipes.map(serializeRecipe),
  });
}));

/* --------------------------------------------- ehitatud veeb (produktsioon) */

/**
 * Serveris jookseb üks protsess: API ja valmis ehitatud React-äpp samalt pordilt.
 * Nii pole eraldi veebiserverit vaja ja brauseri `/api` päringud lähevad
 * automaatselt samale hostile — CORS-i ega proxy't pole.
 *
 * Arenduses seda kausta pole: seal serveerib veebi Vite (:5173) ja proksib
 * `/api` siia. Kaust tekib käsuga `npm run build`.
 */
const webDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'web', 'dist');

if (fs.existsSync(webDist)) {
  // Vite annab varadele räsiga nimed, seega neid tohib pikalt puhverdada.
  app.use(express.static(webDist, { index: false, maxAge: '7d' }));

  // SPA: kõik ülejäänud teed annavad index.html-i, aga API-d ei varjuta.
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(webDist, 'index.html'));
  });
} else {
  console.warn(`Veebi build puudub (${webDist}) — serveerin ainult API-t. Tee: npm run build`);
}

app.use((error: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(error);
  const message = process.env.NODE_ENV === 'production' ? 'Serveri viga' : error.message;
  res.status(500).json({ error: message });
});

const server = app.listen(PORT, () => {
  console.log(`${fs.existsSync(webDist) ? 'Äpp' : 'API'} kuulab: http://localhost:${PORT}`);
  console.log(`Andmebaas:  ${databaseFile}`);
});

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') {
    console.error(
      `\nPort ${PORT} on juba kasutuses — ilmselt jäi eelmine API-protsess taustale.\n\n` +
        `Vabasta port:\n` +
        `  npx kill-port ${PORT}\n` +
        `  PowerShell: Get-NetTCPConnection -LocalPort ${PORT} | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }\n\n` +
        `Või käivita mõnel muul pordil (Git Bash):\n` +
        `  PORT=3002 npm run api\n` +
        `  API_URL=http://localhost:3002 npm run web   # teises aknas\n`,
    );
    process.exit(1);
  }
  throw error;
});
