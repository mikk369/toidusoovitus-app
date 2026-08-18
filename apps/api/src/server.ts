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
import { loadWeights, saveWeights, todayKey } from './profile.js';
import {
  DEFAULT_USER_ID,
  checkPassword,
  clearFailures,
  clearSessionCookie,
  recordFailure,
  requireAuth,
  sessionUser,
  setSessionCookie,
  tooManyAttempts,
  warnAboutWeakConfig,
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
const userIdOf = (req: express.Request): string => req.userId ?? DEFAULT_USER_ID;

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

app.post('/api/login', (req, res) => {
  const ip = req.ip ?? 'unknown';
  if (tooManyAttempts(ip)) {
    return res.status(429).json({ error: 'Liiga palju katseid. Proovi 15 minuti pärast uuesti.' });
  }

  const { password } = req.body ?? {};
  if (typeof password !== 'string' || !password) {
    return res.status(400).json({ error: 'Parool on puudu' });
  }

  if (!checkPassword(password)) {
    recordFailure(ip);
    return res.status(401).json({ error: 'Vale parool' });
  }

  clearFailures(ip);
  setSessionCookie(res, DEFAULT_USER_ID);
  res.json({ userId: DEFAULT_USER_ID });
});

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
 */
app.get('/api/recommendation', asyncRoute(async (req, res) => {
  const userId = userIdOf(req);
  const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
  const mealType = typeof req.query.mealType === 'string' ? req.query.mealType : undefined;
  const day = todayKey();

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

  const result = recommend(recipes, weights, { excludeIds });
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

  res.json({
    ...buildPayload(result.recipe, weights, result.explore),
    rank: result.rank,
    poolSize: result.poolSize,
    day,
    alreadyRated: false,
  });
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
  const [recipes, ratings, likes] = await Promise.all([
    prisma.recipe.count(),
    prisma.rating.count({ where: { userId } }),
    prisma.rating.count({ where: { userId, liked: true } }),
  ]);
  const { liked, disliked } = topPreferences(weights, 8);

  res.json({
    userId,
    stats: { recipes, ratings, likes, dislikes: ratings - likes },
    weights,
    liked: liked.map(([feature, weight]) => ({ feature, label: describeFeature(feature), weight })),
    disliked: disliked.map(([feature, weight]) => ({ feature, label: describeFeature(feature), weight })),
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

app.get('/api/recipes/:id', asyncRoute(async (req, res) => {
  const recipe = await prisma.recipe.findUnique({ where: { id: req.params.id } });
  if (!recipe) return res.status(404).json({ error: 'Retsepti ei leitud' });
  res.json(serializeRecipe(recipe));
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
  res.status(500).json({ error: error.message });
});

warnAboutWeakConfig();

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
