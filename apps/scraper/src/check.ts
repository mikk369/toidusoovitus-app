/**
 * Uue saidi eelkontroll (plaani p. 5.1) — käivitatav tööriistana, et protseduur
 * oleks korratav ja tulemus alati sama kujuga:
 *
 *   npm run scrape -- --check=https://naputoit.ee/retseptid/
 */
import { fetchHtml } from './http.js';
import { isAllowedByRobots } from './robots.js';

export interface CheckResult {
  url: string;
  robotsAllowed: boolean;
  robotsRule?: string;
  bytes: number;
  /** Kas retseptilingid on juba HTML-vastuses (server-renderdatud). */
  recipeLinks: number;
  /** Kas leht pakub schema.org Recipe JSON-LD-d. */
  jsonLdRecipe: boolean;
  wordpress: boolean;
  /** WordPressi REST API — kui saadaval, on see HTML-i parsimisest töökindlam. */
  wpJson: { available: boolean; recipePostTypes: string[] };
  pagination: 'rel=next' | 'page-URL' | 'load-more' | 'puudub';
  verdict: string;
}

const RECIPE_LINK = /href="([^"]*(?:retsept|recipe)[^"]*)"/gi;
const ASSET = /\.(jpg|jpeg|png|webp|gif|css|js|svg|xml|woff2?)(\?|$)/i;

async function fetchJson(url: string): Promise<unknown | null> {
  try {
    const body = await fetchHtml(url, { retries: 0, timeoutMs: 12_000 });
    return JSON.parse(body);
  } catch {
    return null;
  }
}

export async function checkSite(target: string): Promise<CheckResult> {
  const robots = await isAllowedByRobots(target);
  const html = await fetchHtml(target);
  const origin = new URL(target).origin;

  const links = new Set(
    [...html.matchAll(RECIPE_LINK)].map((m) => m[1]).filter((href) => !ASSET.test(href)),
  );

  const wordpress = /wp-content|wp-json|wp-includes/.test(html);
  const wpJson: CheckResult['wpJson'] = { available: false, recipePostTypes: [] };
  if (wordpress) {
    const types = (await fetchJson(`${origin}/wp-json/wp/v2/types`)) as Record<string, unknown> | null;
    if (types) {
      wpJson.available = true;
      wpJson.recipePostTypes = Object.keys(types).filter((key) => /recipe|retsept/i.test(key));
    }
  }

  const jsonLdRecipe = [...html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)]
    .some((match) => {
      try {
        const data = JSON.parse(match[1]);
        const nodes = Array.isArray(data) ? data : ((data as { '@graph'?: unknown[] })['@graph'] ?? [data]);
        return (nodes as { '@type'?: string | string[] }[]).some((node) => {
          const type = node?.['@type'];
          return (Array.isArray(type) ? type : [type]).includes('Recipe');
        });
      } catch {
        return false;
      }
    });

  const pagination: CheckResult['pagination'] = /rel="next"/.test(html)
    ? 'rel=next'
    : /page[=/]\d|paged=/.test(html)
      ? 'page-URL'
      : /load[ -]?more|lae\s*(veel|rohkem)|näita rohkem/i.test(html)
        ? 'load-more'
        : 'puudub';

  const serverRendered = links.size >= 10;
  const verdict = !robots.allowed
    ? 'ÄRA KRAABI — robots.txt keelab'
    : wpJson.recipePostTypes.length > 0
      ? `Kasuta WP REST API-t: /wp-json/wp/v2/${wpJson.recipePostTypes[0]}`
      : wpJson.available
        ? 'Kasuta WP REST API-t: /wp-json/wp/v2/posts (kategooria filtriga)'
        : serverRendered
          ? 'Cheerio sobib — sisu on HTML-vastuses'
          : 'Sisu ei ole HTML-is — vaja API-otspunkti või Playwrighti';

  return {
    url: target,
    robotsAllowed: robots.allowed,
    robotsRule: robots.rule,
    bytes: html.length,
    recipeLinks: links.size,
    jsonLdRecipe,
    wordpress,
    wpJson,
    pagination,
    verdict,
  };
}

export function printCheck(result: CheckResult): void {
  console.log(`\n=== ${result.url} ===`);
  console.log(`  robots.txt:      ${result.robotsAllowed ? 'lubatud' : `KEELATUD (${result.robotsRule})`}`);
  console.log(`  HTML suurus:     ${result.bytes} B`);
  console.log(`  retseptilinke:   ${result.recipeLinks}`);
  console.log(`  JSON-LD Recipe:  ${result.jsonLdRecipe ? 'jah' : 'ei'}`);
  console.log(`  WordPress:       ${result.wordpress ? 'jah' : 'ei'}`);
  console.log(
    `  WP REST API:     ${
      result.wpJson.available
        ? `saadaval${result.wpJson.recipePostTypes.length ? ` (retseptitüübid: ${result.wpJson.recipePostTypes.join(', ')})` : ''}`
        : 'ei'
    }`,
  );
  console.log(`  paginatsioon:    ${result.pagination}`);
  console.log(`  → ${result.verdict}`);
  console.log('\n  Meelespea: autoriõiguse iseloom (kauplus/tootja vs isiklik blogi) tuleb hinnata käsitsi.');
}
