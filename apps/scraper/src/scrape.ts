import { fetchHtml, sleep } from './http.js';
import { isAllowedByRobots } from './robots.js';
import { upsertRecipe } from './store.js';
import type { ListingEntry, ParsedRecipe, SiteAdapter } from './types.js';

export interface ScrapeOptions {
  adapter: SiteAdapter;
  category: string;
  maxPages: number;
  delayMs: number;
  dryRun: boolean;
  /** Piira retseptide arvu (testimiseks, plaani p. 7.6). */
  limit?: number;
  /** Jäta alalehe päring vahele — kasutab ainult listingu andmeid. */
  skipDetails?: boolean;
  /** Ära lae alalehte uuesti, kui see URL on juba andmebaasis. */
  skipExisting?: Set<string>;
}

export interface ScrapeStats {
  pages: number;
  found: number;
  created: number;
  updated: number;
  skipped: number;
  errors: { url: string; message: string }[];
}

function log(message: string) {
  console.log(message);
}

export async function scrapeCategory(options: ScrapeOptions): Promise<ScrapeStats> {
  const { adapter, category, maxPages, delayMs, dryRun, limit, skipDetails, skipExisting } = options;
  const startUrl = adapter.categories[category];
  if (!startUrl) {
    throw new Error(
      `Tundmatu kategooria "${category}". Valikud: ${Object.keys(adapter.categories).join(', ')}`,
    );
  }

  const robots = await isAllowedByRobots(startUrl);
  if (!robots.allowed) {
    throw new Error(`robots.txt keelab selle tee (reegel: ${robots.rule}). Scrape katkestatud.`);
  }
  if (robots.rule) log(`  hoiatus: ${robots.rule}`);

  const stats: ScrapeStats = { pages: 0, found: 0, created: 0, updated: 0, skipped: 0, errors: [] };
  const seen = new Set<string>();
  let pageUrl: string | null = startUrl;

  while (pageUrl && stats.pages < maxPages) {
    log(`\n[leht ${stats.pages + 1}] ${pageUrl}`);
    let html: string;
    try {
      html = await fetchHtml(pageUrl);
    } catch (error) {
      // Üks vigane leht ei tohi tervet scrape'i katkestada (plaani p. 3.3)
      stats.errors.push({ url: pageUrl, message: (error as Error).message });
      console.error(`  VIGA listing-lehel: ${(error as Error).message}`);
      break;
    }
    stats.pages++;

    const entries = adapter.parseListingPage(html, pageUrl);
    log(`  leitud ${entries.length} retsepti-linki`);

    for (const entry of entries) {
      if (limit != null && stats.found >= limit) break;
      if (seen.has(entry.url)) continue;
      seen.add(entry.url);
      stats.found++;

      if (skipExisting?.has(entry.url)) {
        stats.skipped++;
        log(`  · vahele (juba olemas): ${entry.title ?? entry.url}`);
        continue;
      }

      try {
        const recipe = await scrapeRecipe(adapter, entry, { delayMs, skipDetails });
        if (dryRun) {
          log(`  ~ [dry-run] ${describe(recipe)}`);
          continue;
        }
        const result = await upsertRecipe(recipe);
        stats[result === 'created' ? 'created' : 'updated']++;
        log(`  ${result === 'created' ? '+' : '↻'} ${describe(recipe)}`);
      } catch (error) {
        stats.errors.push({ url: entry.url, message: (error as Error).message });
        console.error(`  VIGA ${entry.url}: ${(error as Error).message}`);
      }
    }

    if (limit != null && stats.found >= limit) {
      log('\n  limiit täis, lõpetan.');
      break;
    }

    const nextUrl = adapter.getNextPageUrl(html, pageUrl);
    pageUrl = nextUrl;
    if (pageUrl) await sleep(delayMs);
  }

  return stats;
}

async function scrapeRecipe(
  adapter: SiteAdapter,
  entry: ListingEntry,
  opts: { delayMs: number; skipDetails?: boolean },
): Promise<ParsedRecipe> {
  if (opts.skipDetails) {
    return {
      sourceSite: adapter.siteName,
      sourceUrl: entry.url,
      title: entry.title ?? entry.url,
      imageUrl: entry.imageUrl ?? null,
      prepTimeMinutes: entry.prepTimeMinutes ?? null,
      difficulty: entry.difficulty ?? null,
    };
  }
  await sleep(opts.delayMs);
  const html = await fetchHtml(entry.url);
  return adapter.parseRecipePage(html, entry.url, entry);
}

function describe(recipe: ParsedRecipe): string {
  const bits = [
    recipe.cuisine,
    recipe.mainIngredient,
    recipe.difficulty,
    recipe.prepTimeMinutes ? `${recipe.prepTimeMinutes} min` : null,
    recipe.ingredients?.length ? `${recipe.ingredients.length} koostisainet` : null,
  ].filter(Boolean);
  return `${recipe.title}${bits.length ? ` (${bits.join(', ')})` : ''}`;
}
