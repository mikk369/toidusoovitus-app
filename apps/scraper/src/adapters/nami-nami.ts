import * as cheerio from 'cheerio';
import { USER_AGENT } from '../http.js';
import type { FetchedPage, JsonSiteAdapter, ParsedRecipe } from '../types.js';

const BASE = 'https://nami-nami.ee';
const LISTING_URL = `${BASE}/recipes/getRecipes`;
const PER_PAGE = 10;

/**
 * Nami-nami.ee on kohandatud PHP-rakendus (mitte WordPress).
 * Retseptide nimekiri tuleb POST-päringuga `/recipes/getRecipes` endpointile,
 * mis tagastab HTML-fragmenti (~10 retsepti lehe kohta, ~1900 lehte kokku).
 * Retsepti detailid (koostisosad, juhised, kategooriad) on retsepti enda lehel.
 */

// --- Nami-nami tüübid → meie andmemudeli väljad ---

const TYPE_TO_MEAL = new Map([
  ['liharoog', 'õhtusöök'],
  ['linnuliharoog', 'õhtusöök'],
  ['kala ja mereannid', 'õhtusöök'],
  ['aedviljaroad', 'õhtusöök'],
  ['juurviljatoidud', 'õhtusöök'],
  ['hautised ja pajaroad', 'õhtusöök'],
  ['seened', 'õhtusöök'],
  ['vokiroog', 'õhtusöök'],
  ['vormiroog', 'õhtusöök'],
  ['hakkliha- või vorstiroog', 'õhtusöök'],
  ['sealiharoog', 'õhtusöök'],
  ['veiseliharoog', 'õhtusöök'],
  ['lambaliharoog', 'õhtusöök'],
  ['ulukiliharoog', 'õhtusöök'],
  ['makaronid, pasta, nuudlid', 'õhtusöök'],
  ['riis ja tangud', 'õhtusöök'],
  ['roog kaunviljadest', 'õhtusöök'],
  ['tofu- või sojaroog', 'õhtusöök'],
  ['supp', 'supp'],
  ['salat', 'salat'],
  ['magusad küpsetised ja tordid', 'magustoit'],
  ['magustoit', 'magustoit'],
  ['jäätised jm külmutatud magustoidud', 'magustoit'],
  ['šokolaadiga magusroad', 'magustoit'],
  ['suupisted', 'suupiste'],
  ['võileivad ja wrapid', 'suupiste'],
  ['jook (alkoholiga)', 'jook'],
  ['jook (alkoholivaba)', 'jook'],
  ['puder', 'hommikusöök'],
  ['pannkoogid ja vahvlid', 'hommikusöök'],
  ['leib/sai', 'hommikusöök'],
]);

const TYPE_TO_MAIN_INGREDIENT = new Map([
  ['liharoog', 'liha'],
  ['sealiharoog', 'sealiha'],
  ['veiseliharoog', 'veiseliha'],
  ['lambaliharoog', 'lambaliha'],
  ['ulukiliharoog', 'ulukiliha'],
  ['linnuliharoog', 'linnuliha'],
  ['kala ja mereannid', 'kala'],
  ['seened', 'seened'],
  ['aedviljaroad', 'köögiviljad'],
  ['juurviljatoidud', 'köögiviljad'],
  ['makaronid, pasta, nuudlid', 'pasta'],
  ['riis ja tangud', 'riis'],
  ['roog kaunviljadest', 'kaunviljad'],
  ['munatoidud', 'munad'],
  ['juustutoidud', 'juust'],
  ['kohupiimatoidud', 'piimatooted'],
  ['tofu- või sojaroog', 'tofu'],
  ['marjad ja puuviljad', 'puuviljad'],
  ['hakkliha- või vorstiroog', 'liha'],
]);

const LIFESTYLE_TYPES = new Map([
  ['gluteenivaba', 'gluteenivaba'],
  ['laktoosivaba', 'laktoosivaba'],
  ['kaseiinivaba', 'kaseiinivaba'],
  ['munavaba', 'munavaba'],
  ['veganlik', 'vegan'],
  ['toortoit', 'toortoit'],
  ['paleo', 'paleo'],
  ['lchf e süsivesikutevaene', 'lchf'],
  ['imiku- ja lasteroad', 'lastele'],
]);

function classifyTypes(types: string[]) {
  const lower = types.map((t) => t.toLowerCase());
  const result = {
    mealType: null as string | null,
    mainIngredient: null as string | null,
    lifestyleTags: [] as string[],
  };

  for (const type of lower) {
    if (!result.mealType && TYPE_TO_MEAL.has(type)) result.mealType = TYPE_TO_MEAL.get(type)!;
    if (!result.mainIngredient && TYPE_TO_MAIN_INGREDIENT.has(type))
      result.mainIngredient = TYPE_TO_MAIN_INGREDIENT.get(type)!;
    if (LIFESTYLE_TYPES.has(type)) {
      const tag = LIFESTYLE_TYPES.get(type)!;
      if (!result.lifestyleTags.includes(tag)) result.lifestyleTags.push(tag);
    }
  }

  return result;
}

/** Rahvusköögi nimi → meie ühtne väärtus. */
const CUISINE_ALIASES = new Map([
  ['eesti', 'eesti'],
  ['soome', 'soome'],
  ['rootsi', 'rootsi'],
  ['itaalia', 'itaalia'],
  ['prantsuse', 'prantsuse'],
  ['hispaania', 'hispaania'],
  ['kreeka', 'kreeka'],
  ['türgi', 'türgi'],
  ['hiina', 'hiina'],
  ['jaapani', 'jaapani'],
  ['tai', 'tai'],
  ['india', 'india'],
  ['korea', 'korea'],
  ['vietnami', 'vietnami'],
  ['mehhiko', 'mehhiko'],
  ['ameerika (usa)', 'ameerika'],
  ['araabia', 'araabia'],
  ['gruusia', 'gruusia'],
  ['maroko', 'maroko'],
]);

function normalizeCuisine(raw: string): string | null {
  const lower = raw.toLowerCase().trim();
  for (const [needle, value] of CUISINE_ALIASES) {
    if (lower.includes(needle)) return value;
  }
  // Kasuta toorväärtust, kui vähemalt 3-täheline
  return lower.length >= 3 ? lower : null;
}

/** POST-päring nami-nami AJAX endpointile. */
async function postHtml(url: string, body: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'User-Agent': USER_AGENT,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'text/html, */*;q=0.01',
        'Accept-Language': 'et-EE,et;q=0.9,en;q=0.8',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body,
      signal: controller.signal,
      redirect: 'follow',
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}

function pageUrl(page: number): string {
  // URL-i kodeerimine: leheküljenumber on query-stiilis parameeter,
  // aga kuna fetchPage saab selle stringina, kodeerime lehe numbri URL-i sisse.
  return `${LISTING_URL}?_page=${page}`;
}

export const namiNamiAdapter: JsonSiteAdapter = {
  kind: 'json',
  siteName: 'nami-nami.ee',
  categories: { koik: pageUrl(1) },
  defaultCategories: ['koik'],

  async fetchPage(url: string): Promise<FetchedPage> {
    const page = Number(new URL(url).searchParams.get('_page') ?? '1');
    const html = await postHtml(LISTING_URL, `block=last&page=${page}`);
    const $ = cheerio.load(html);

    const recipes: ParsedRecipe[] = [];
    const items = $('.grid__brick');

    items.each((_, el) => {
      const item = $(el);
      const anchor = item.find('a').first();
      const href = anchor.attr('href');
      if (!href || !href.startsWith('/retsept/')) return;

      const sourceUrl = `${BASE}${href}`;
      const title = item.find('.intro').text().trim();
      if (!title) return;

      let imageUrl: string | null = null;
      const img = item.find('img').first();
      const src = img.attr('src');
      if (src && !src.includes('placeholder.jpg')) {
        imageUrl = src.startsWith('http') ? src : `${BASE}${src}`;
      }

      recipes.push({
        sourceSite: 'nami-nami.ee',
        sourceUrl,
        title,
        imageUrl,
        prepTimeMinutes: null,
        difficulty: null,
        mealType: null,
        cuisine: null,
        mainIngredient: null,
        lifestyleTags: [],
        ingredients: [],
        instructions: null,
      });
    });

    // Kui leht on tühi, pole järgmist lehte
    const nextUrl = recipes.length >= PER_PAGE ? pageUrl(page + 1) : null;
    return { recipes, nextUrl };
  },

  enrichFromHtml(html: string, _url: string, base: ParsedRecipe): ParsedRecipe {
    const $ = cheerio.load(html);

    // --- Pealkiri (varuvariant, kui listing-pealkiri oli lühendatud) ---
    const title = $('h1.title').first().text().trim() || base.title;

    // --- Pilt (OG-meta on kõige usaldusväärsem) ---
    const ogImage = $('meta[property="og:image"]').attr('content') ?? null;
    const imageUrl = ogImage ?? base.imageUrl;

    // --- Metaandmed .rec-row.detail plokist ---
    const servings = $('.val-serv').text().trim() || null;
    const cookingMethod = $('.val-prep').text().trim() || null;
    const prepTimeRaw = $('.val-time').text().trim() || null;
    const course = $('.val-type').text().trim() || null;

    // Valmistusaeg — kui lehel on number, kasuta seda
    let prepTimeMinutes: number | null = null;
    if (prepTimeRaw) {
      const hours = prepTimeRaw.match(/(\d+)\s*(?:h|tund)/i);
      const minutes = prepTimeRaw.match(/(\d+)\s*(?:min|m\b)/i);
      if (hours) prepTimeMinutes = (prepTimeMinutes ?? 0) + Number(hours[1]) * 60;
      if (minutes) prepTimeMinutes = (prepTimeMinutes ?? 0) + Number(minutes[1]);
      if (!prepTimeMinutes) {
        const bare = prepTimeRaw.match(/^(\d+)$/);
        if (bare) prepTimeMinutes = Number(bare[1]);
      }
    }

    // --- Kategooriad/sildid ---
    const types: string[] = [];
    $('.rec-row.tags a').each((_, el) => {
      const text = $(el).text().trim();
      if (text) types.push(text);
    });

    const classified = classifyTypes(types);

    // Kui toidukorda ei saadud siltidest, proovi "Käik" väljalt
    if (!classified.mealType && course) {
      const courseLower = course.toLowerCase();
      if (courseLower.includes('pearoog') || courseLower.includes('põhiroog')) classified.mealType = 'õhtusöök';
      else if (courseLower.includes('eelroog') || courseLower.includes('suupiste') || courseLower.includes('eine'))
        classified.mealType = 'suupiste';
      else if (courseLower.includes('magus')) classified.mealType = 'magustoit';
      else if (courseLower.includes('jook')) classified.mealType = 'jook';
    }

    // --- Rahvusköök (OG description-is on mõnikord vihjeid, aga peamiselt puudub) ---
    // Nami-namil pole rahvuskööki retsepti lehel otseselt välja toodud,
    // aga URL-i filtris on country-parameetrid. Jätame null, kui pole infot.
    let cuisine: string | null = null;
    // Mõnikord on rahvusköök mainitud pealkirjas
    for (const [needle, value] of CUISINE_ALIASES) {
      if (title.toLowerCase().includes(needle)) {
        cuisine = value;
        break;
      }
    }

    // --- Koostisosad ---
    const ingredientSection = $('h3')
      .filter((_, el) => $(el).text().includes('Koostisosad'))
      .closest('.heading-position')
      .next('section.block');

    const ingredients: string[] = [];
    ingredientSection.find('p').each((_, el) => {
      const text = $(el).text().replace(/\s+/g, ' ').trim();
      if (text.length > 1) ingredients.push(text);
    });

    // --- Valmistamisjuhised ---
    const instructionSection = $('h3')
      .filter((_, el) => $(el).text().includes('Valmistamine'))
      .closest('.heading-position')
      .next('section.block');

    const instructionParagraphs: string[] = [];
    instructionSection.find('p').each((_, el) => {
      const text = $(el).text().replace(/\s+/g, ' ').trim();
      if (text.length > 1) instructionParagraphs.push(text);
    });
    const instructions = instructionParagraphs.join('\n\n').trim() || null;

    return {
      ...base,
      title,
      imageUrl,
      prepTimeMinutes,
      difficulty: null, // Nami-namil pole raskusastet
      mealType: classified.mealType,
      cuisine,
      mainIngredient: classified.mainIngredient,
      lifestyleTags: classified.lifestyleTags,
      ingredients: ingredients.length > 0 ? ingredients : base.ingredients,
      instructions,
    };
  },
};
