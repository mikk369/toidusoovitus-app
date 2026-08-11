import { fetchHtml } from './http.js';

/**
 * Lihtne robots.txt kontroll (plaani p. 3.3 / p. 6): vaatab `User-agent: *` blokki
 * ja kontrollib, kas soovitud tee on Disallow-nimekirjas.
 */
export async function isAllowedByRobots(targetUrl: string): Promise<{ allowed: boolean; rule?: string }> {
  const url = new URL(targetUrl);
  const robotsUrl = `${url.origin}/robots.txt`;

  let body: string;
  try {
    body = await fetchHtml(robotsUrl, { retries: 1, timeoutMs: 10_000 });
  } catch {
    // robots.txt puudub või ei vastanud — vaikimisi lubatud, aga anname märku
    return { allowed: true, rule: 'robots.txt ei õnnestunud lugeda' };
  }

  const disallows: string[] = [];
  let inWildcardGroup = false;

  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.split('#')[0].trim();
    if (!line) continue;
    const [rawKey, ...rest] = line.split(':');
    const key = rawKey.trim().toLowerCase();
    const value = rest.join(':').trim();

    if (key === 'user-agent') {
      inWildcardGroup = value === '*';
    } else if (key === 'disallow' && inWildcardGroup && value) {
      disallows.push(value);
    }
  }

  const path = url.pathname + url.search;
  for (const rule of disallows) {
    if (matchesRule(path, rule)) return { allowed: false, rule };
  }
  return { allowed: true };
}

/**
 * robots.txt mustri sobitamine: `*` tähendab suvalist lõiku ja `$` rea lõppu.
 * Muster seotakse tee algusega, mitte suvalise kohaga — nii ei muutu näiteks
 * `/*add-to-cart=*` reegel kogu saidi keeluks.
 */
export function matchesRule(path: string, rule: string): boolean {
  const anchoredEnd = rule.endsWith('$');
  const pattern = (anchoredEnd ? rule.slice(0, -1) : rule)
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*');
  return new RegExp(`^${pattern}${anchoredEnd ? '$' : ''}`).test(path);
}
