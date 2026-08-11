import * as cheerio from 'cheerio';
import type { HtmlSiteAdapter, ListingEntry, ParsedRecipe } from '../types.js';

const BASE = 'https://www.rimi.ee';

/**
 * Rimi kategooriad (kraabitud lehe enda kategooriamenüüst).
 * Võti = URL-i lõpp, mida saab anda `--category=` argumendina.
 */
export const RIMI_CATEGORIES = {
  ohtusook: `${BASE}/retseptid/ohtusook`,
  lounasook: `${BASE}/retseptid/lounasook`,
  hommikusook: `${BASE}/retseptid/hommikusook`,
  supid: `${BASE}/retseptid/supid`,
  salatid: `${BASE}/retseptid/salatid`,
  ahjuroad: `${BASE}/retseptid/ahjuroad`,
  hautised: `${BASE}/retseptid/hautised`,
  pasta: `${BASE}/retseptid/pasta`,
  magustoidud: `${BASE}/retseptid/magustoidud`,
  suupisted: `${BASE}/retseptid/suupisted`,
} as const;

// --- Rimi kategooriasõnastik → meie andmemudeli väljad ---

const MEAL_TYPES = new Map([
  ['hommikusöök', 'hommikusöök'],
  ['lõunasöök', 'lõunasöök'],
  ['õhtusöök', 'õhtusöök'],
  ['magustoidud', 'magustoit'],
  ['suupisted', 'suupiste'],
  ['joogid', 'jook'],
  ['supid', 'supp'],
  ['salatid', 'salat'],
]);

const CUISINES = new Map([
  ['eesti', 'eesti'],
  ['aasia', 'aasia'],
  ['mehhiko', 'mehhiko'],
  ['vahemeri', 'vahemeri'],
]);

/** Järjekord loeb: esimene sobiv võidab, seega spetsiifilisemad ette. */
const MAIN_INGREDIENTS: [string, string][] = [
  ['sealiha', 'sealiha'],
  ['veiseliha', 'veiseliha'],
  ['linnuliha', 'linnuliha'],
  ['kala ja mereannid', 'kala'],
  ['seened', 'seened'],
  ['kartul', 'kartul'],
  ['riis', 'riis'],
  ['pasta', 'pasta'],
  ['terad ja kaunviljad', 'kaunviljad'],
  ['piimatooted ja munad', 'piimatooted'],
  ['pähklid ja seemned', 'pähklid'],
  ['puuviljad ja marjad', 'puuviljad'],
  ['köögiviljad', 'köögiviljad'],
  ['liha', 'liha'],
];

const LIFESTYLE_TAGS = new Map([
  ['vegan', 'vegan'],
  ['taimetoit', 'taimetoit'],
  ['gluteenivaba', 'gluteenivaba'],
  ['laktoosivaba', 'laktoosivaba'],
  ['tervislikud retseptid', 'tervislik'],
  ['vahemere dieet', 'vahemere-dieet'],
  ['keto dieet', 'keto'],
  ['lastele', 'lastele'],
  ['tarbime targalt', 'tarbime-targalt'],
  ['grill', 'grill'],
]);

/** "1h 20min", "20min", "1 h" → minutid. */
export function parseDuration(text: string | undefined | null): number | null {
  if (!text) return null;
  const cleaned = text.toLowerCase().replace(/\s+/g, ' ');
  const hours = cleaned.match(/(\d+)\s*(?:h|tund)/);
  const minutes = cleaned.match(/(\d+)\s*(?:min|m\b)/);
  let total = 0;
  if (hours) total += Number(hours[1]) * 60;
  if (minutes) total += Number(minutes[1]);
  if (total === 0) {
    const bare = cleaned.match(/^(\d+)$/);
    if (bare) total = Number(bare[1]);
  }
  return total > 0 ? total : null;
}

/** ISO 8601 kestus JSON-LD-st, nt "PT1H20M". */
export function parseIsoDuration(value: string | undefined | null): number | null {
  if (!value) return null;
  const match = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/i.exec(value.trim());
  if (!match) return null;
  const [, d, h, m] = match;
  const total = Number(d ?? 0) * 1440 + Number(h ?? 0) * 60 + Number(m ?? 0);
  return total > 0 ? total : null;
}

const DIFFICULTIES = ['Lihtne', 'Keskmine', 'Keeruline'];

function findDifficulty(text: string): string | null {
  const lower = text.toLowerCase();
  return DIFFICULTIES.find((d) => lower.includes(d.toLowerCase())) ?? null;
}

function absolute(href: string | undefined): string | null {
  if (!href) return null;
  try {
    return new URL(href, BASE).toString().split('#')[0];
  } catch {
    return null;
  }
}

/** Retseptilehe URL on kujul /retseptid/<slug>/<id> — kategoorialehed jäävad välja. */
function isRecipeUrl(url: string): boolean {
  return /\/retseptid\/[^/]+\/\d+$/.test(new URL(url, BASE).pathname);
}

interface JsonLdRecipe {
  '@type'?: string | string[];
  name?: string;
  image?: string | string[] | { url?: string };
  totalTime?: string;
  cookTime?: string;
  prepTime?: string;
  recipeCategory?: string | string[];
  recipeCuisine?: string | string[];
  keywords?: string;
  recipeIngredient?: string[];
  recipeInstructions?: unknown;
}

function extractJsonLdRecipe($: cheerio.CheerioAPI): JsonLdRecipe | null {
  const blocks = $('script[type="application/ld+json"]')
    .map((_, el) => $(el).contents().text())
    .get();

  for (const block of blocks) {
    let data: unknown;
    try {
      data = JSON.parse(block);
    } catch {
      continue;
    }
    const candidates = Array.isArray(data) ? data : [data];
    for (const candidate of candidates) {
      const node = candidate as JsonLdRecipe & { '@graph'?: JsonLdRecipe[] };
      const nested = node['@graph'] ? node['@graph'] : [node];
      for (const item of nested) {
        const type = item?.['@type'];
        const types = Array.isArray(type) ? type : [type];
        if (types.includes('Recipe')) return item;
      }
    }
  }
  return null;
}

function toStringList(value: string | string[] | undefined): string[] {
  if (!value) return [];
  const parts = Array.isArray(value) ? value : value.split(',');
  return parts.map((p) => String(p).trim()).filter(Boolean);
}

function flattenInstructions(value: unknown): string[] {
  if (!value) return [];
  if (typeof value === 'string') return [value.trim()];
  if (Array.isArray(value)) return value.flatMap(flattenInstructions);
  if (typeof value === 'object') {
    const node = value as { text?: string; name?: string; itemListElement?: unknown };
    if (node.itemListElement) return flattenInstructions(node.itemListElement);
    const text = node.text ?? node.name;
    return text ? [String(text).trim()] : [];
  }
  return [];
}

/** Rimi kategooriasildid → meie struktureeritud väljad. */
export function classifyCategories(categories: string[]) {
  const lower = categories.map((c) => c.toLowerCase());
  const result = {
    mealType: null as string | null,
    cuisine: null as string | null,
    mainIngredient: null as string | null,
    lifestyleTags: [] as string[],
  };

  for (const category of lower) {
    if (!result.mealType && MEAL_TYPES.has(category)) result.mealType = MEAL_TYPES.get(category)!;
    if (!result.cuisine && CUISINES.has(category)) result.cuisine = CUISINES.get(category)!;
    if (LIFESTYLE_TAGS.has(category)) {
      const tag = LIFESTYLE_TAGS.get(category)!;
      if (!result.lifestyleTags.includes(tag)) result.lifestyleTags.push(tag);
    }
  }

  for (const [needle, value] of MAIN_INGREDIENTS) {
    if (lower.includes(needle)) {
      result.mainIngredient = value;
      break;
    }
  }

  return result;
}

export const rimiAdapter: HtmlSiteAdapter = {
  siteName: 'rimi.ee',
  categories: { ...RIMI_CATEGORIES },
  defaultCategories: ['ohtusook', 'lounasook', 'supid', 'salatid', 'ahjuroad', 'hautised', 'pasta'],

  /** Listing-lehel on juba pealkiri, pilt, valmistusaeg ja raskusaste (plaani p. 3.2). */
  parseListingPage(html: string): ListingEntry[] {
    const $ = cheerio.load(html);
    const entries: ListingEntry[] = [];
    const seen = new Set<string>();

    $('.recipes-item').each((_, el) => {
      const item = $(el);
      const url = absolute(item.find('a.title').attr('href') ?? item.find('a.background__link').attr('href'));
      if (!url || !isRecipeUrl(url) || seen.has(url)) return;
      seen.add(url);

      const details = item.find('.details').text().replace(/\s+/g, ' ').trim();
      entries.push({
        url,
        title: item.find('a.title h4').text().trim() || item.find('a.title').text().trim() || undefined,
        imageUrl: item.find('.image').attr('data-bg') ?? undefined,
        prepTimeMinutes: parseDuration(details.split(/[·|]/)[0]),
        difficulty: findDifficulty(details),
      });
    });

    return entries;
  },

  getNextPageUrl(html: string, currentUrl: string): string | null {
    const $ = cheerio.load(html);
    const next = $('.pagination a[rel="next"]').attr('href');
    const url = absolute(next);
    return url && url !== currentUrl ? url : null;
  },

  /** Rimi väljastab schema.org Recipe JSON-LD-d — see on stabiilsem kui CSS-selektorid. */
  parseRecipePage(html: string, url: string, listing?: ListingEntry): ParsedRecipe {
    const $ = cheerio.load(html);
    const ld = extractJsonLdRecipe($);

    const title =
      ld?.name?.trim() || $('.recipe-open__title').first().text().trim() || listing?.title?.trim() || '';
    if (!title) throw new Error('Pealkirja ei leitud');

    const detailsText = $('.recipe-open__details').text().replace(/\s+/g, ' ').trim();

    const image = Array.isArray(ld?.image)
      ? ld?.image[0]
      : typeof ld?.image === 'string'
        ? ld.image
        : (ld?.image as { url?: string } | undefined)?.url;

    const categories = [
      ...toStringList(ld?.recipeCategory),
      ...toStringList(ld?.recipeCuisine),
      ...toStringList(ld?.keywords),
      // varuvariant: leivapuru-navigatsioon ja sildid lehel
      ...$('.breadcrumbs a, .tag').map((_, el) => $(el).text().trim()).get(),
    ];
    const classified = classifyCategories(categories);

    const instructions = flattenInstructions(ld?.recipeInstructions);
    const fallbackInstructions = $('.recipe-open__content__text').text().replace(/\n{3,}/g, '\n\n').trim();

    const ingredients = (ld?.recipeIngredient ?? [])
      .map((line) => String(line).replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    const fallbackIngredients = $('.recipe-open__additions-item, .js-ingredient-item')
      .map((_, el) => $(el).text().replace(/\s+/g, ' ').trim())
      .get()
      .filter(Boolean);

    return {
      sourceSite: rimiAdapter.siteName,
      sourceUrl: url,
      title,
      imageUrl: image ?? listing?.imageUrl ?? null,
      prepTimeMinutes:
        parseIsoDuration(ld?.totalTime ?? ld?.cookTime ?? ld?.prepTime) ??
        parseDuration(detailsText) ??
        listing?.prepTimeMinutes ??
        null,
      difficulty: findDifficulty(detailsText) ?? listing?.difficulty ?? null,
      mealType: classified.mealType,
      cuisine: classified.cuisine,
      mainIngredient: classified.mainIngredient,
      lifestyleTags: classified.lifestyleTags,
      ingredients: ingredients.length > 0 ? ingredients : fallbackIngredients,
      instructions: instructions.length > 0 ? instructions.join('\n\n') : fallbackInstructions || null,
    };
  },
};
