import * as cheerio from 'cheerio';
import { fetchResponse } from '../http.js';
import type { FetchedPage, JsonSiteAdapter, ParsedRecipe } from '../types.js';

const BASE = 'https://umami.ee';
const API = `${BASE}/wp-json/wp/v2/recipe`;
const PER_PAGE = 50;

/**
 * Umami kasutab WordPressi REST API-t oma `recipe` postitüübiga (513 retsepti).
 * Üks päring annab korraga 50 retsepti koos taksonoomiatega (course, cuisine,
 * ingredient), seega kogu kataloogi jaoks kulub ~11 päringut — HTML-i kraapides
 * kuluks 513. Ainus asi, mida API ei väljasta, on valmistusjuhised; need
 * korjame retsepti enda lehelt (`enrichFromHtml`).
 */

/** Umami `course` väärtused, mis sobivad õhtusöögiks. */
const DINNER_COURSES = new Set(['pearoad', 'liharoad', 'kala ja mereannid', 'supid', 'pasta', 'salatid']);
const DESSERT_COURSES = new Set(['magustoidud', 'koogid', 'küpsetised']);
const SNACK_COURSES = new Set(['suupisted', 'eelroad']);

const COURSE_TO_MAIN: [string, string][] = [
  ['liharoad', 'liha'],
  ['kala ja mereannid', 'kala'],
  ['pasta', 'pasta'],
  ['taimetoidud', 'köögiviljad'],
];

const COURSE_TO_LIFESTYLE = new Map([
  ['taimetoidud', 'taimetoit'],
  ['tervisetoidud', 'tervislik'],
]);

/** Laiad piirkonnad — kui olemas on täpsem köök (nt Itaalia), eelista seda. */
const BROAD_CUISINES = new Set([
  'euroopa',
  'aasia',
  'muu aasia',
  'lõuna- ja põhja-ameerika',
  'okeaania',
  'aafrika',
  'lähis-ida',
]);

/** Ühtlusta Rimi sõnavaraga, et õpitud kaalud kanduks saitide vahel üle. */
const CUISINE_ALIASES = new Map([
  ['vahemeremaad', 'vahemeri'],
  ['lõuna- ja põhja-ameerika', 'ameerika'],
  ['muu aasia', 'aasia'],
]);

export function pickMealType(courses: string[]): string | null {
  if (courses.some((c) => DINNER_COURSES.has(c))) return 'õhtusöök';
  if (courses.some((c) => DESSERT_COURSES.has(c))) return 'magustoit';
  if (courses.some((c) => SNACK_COURSES.has(c))) return 'suupiste';
  if (courses.includes('joogid')) return 'jook';
  // "Taimetoidud" pole päris toidukord, aga üksinda seistes on tegu põhiroaga
  if (courses.includes('taimetoidud')) return 'õhtusöök';
  return null;
}

export function pickCuisine(cuisines: string[]): string | null {
  if (cuisines.length === 0) return null;
  const specific = cuisines.find((c) => !BROAD_CUISINES.has(c));
  const chosen = specific ?? cuisines[0];
  return CUISINE_ALIASES.get(chosen) ?? chosen;
}

export function pickMainIngredient(courses: string[]): string | null {
  for (const [course, value] of COURSE_TO_MAIN) {
    if (courses.includes(course)) return value;
  }
  return null;
}

interface WpTerm {
  taxonomy?: string;
  name?: string;
}

interface WpRecipe {
  link?: string;
  title?: { rendered?: string };
  _embedded?: {
    'wp:featuredmedia'?: { source_url?: string }[];
    'wp:term'?: WpTerm[][];
  };
}

/** WordPress väljastab pealkirjad HTML-olemitega (&#8211; jne). */
function decodeEntities(value: string): string {
  return cheerio.load(`<span>${value}</span>`)('span').text().trim();
}

function termsOf(post: WpRecipe, taxonomy: string): string[] {
  const groups = post._embedded?.['wp:term'] ?? [];
  return groups
    .flat()
    .filter((term) => term?.taxonomy === taxonomy && term.name)
    .map((term) => decodeEntities(term.name!));
}

export function toRecipe(post: WpRecipe): ParsedRecipe | null {
  const sourceUrl = post.link;
  const title = post.title?.rendered ? decodeEntities(post.title.rendered) : '';
  if (!sourceUrl || !title) return null;

  const courses = termsOf(post, 'course').map((c) => c.toLowerCase());
  const cuisines = termsOf(post, 'cuisine').map((c) => c.toLowerCase());
  const ingredients = termsOf(post, 'ingredient');

  const lifestyleTags = courses
    .map((course) => COURSE_TO_LIFESTYLE.get(course))
    .filter((tag): tag is string => Boolean(tag));

  return {
    sourceSite: 'umami.ee',
    sourceUrl,
    title,
    imageUrl: post._embedded?.['wp:featuredmedia']?.[0]?.source_url ?? null,
    // Umami ei avalda valmistusaega ega raskusastet
    prepTimeMinutes: null,
    difficulty: null,
    mealType: pickMealType(courses),
    cuisine: pickCuisine(cuisines),
    mainIngredient: pickMainIngredient(courses),
    lifestyleTags,
    ingredients,
    instructions: null,
  };
}

function pageUrl(page: number): string {
  return `${API}?per_page=${PER_PAGE}&page=${page}&_embed=1`;
}

export const umamiAdapter: JsonSiteAdapter = {
  kind: 'json',
  siteName: 'umami.ee',
  // Üks läbimine katab kogu kataloogi; toidukord tuletatakse `course` taksonoomiast
  categories: { koik: pageUrl(1) },
  defaultCategories: ['koik'],

  async fetchPage(url: string): Promise<FetchedPage> {
    const response = await fetchResponse(url);
    const posts = (await response.json()) as WpRecipe[];

    const totalPages = Number(response.headers.get('x-wp-totalpages') ?? '1');
    const current = Number(new URL(url).searchParams.get('page') ?? '1');

    return {
      recipes: posts.map(toRecipe).filter((recipe): recipe is ParsedRecipe => recipe !== null),
      nextUrl: current < totalPages ? pageUrl(current + 1) : null,
    };
  },

  /**
   * Juhised on ainult retsepti enda lehel. Umamil on kaks küljendust:
   * `recipe`-tüüpi lehel `.single-recipe-content`, tavalisel postitusel
   * `.entry-content` — proovime mõlemat.
   */
  enrichFromHtml(html: string, _url: string, base: ParsedRecipe): ParsedRecipe {
    const $ = cheerio.load(html);

    let content = $('.single-recipe-content').first();
    if (content.length === 0 || content.text().trim().length < 50) {
      content = $('.entry-content').first();
    }

    // Uudiskirja-vormid, jagamisnupud ja külgriba-vidinad ei kuulu retsepti juurde
    content
      .find('script, style, form, nav, [class*=widget], .sharedaddy, .recipe-tooltip, .wpurp-recipe-stars, .comments-area')
      .remove();

    const paragraphs = content
      .find('p, li')
      .map((_, el) => $(el).text().replace(/\s+/g, ' ').trim())
      .get()
      .filter((text) => text.length > 1);

    const instructions = paragraphs.join('\n\n').trim();
    return { ...base, instructions: instructions || base.instructions };
  },
};
