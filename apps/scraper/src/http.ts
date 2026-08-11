export const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface FetchOptions {
  /** Mitu korda proovida uuesti võrguvea või 5xx korral. */
  retries?: number;
  timeoutMs?: number;
}

/** Nagu `fetchHtml`, aga tagastab terve vastuse (nt paginatsiooni päiste jaoks). */
export async function fetchResponse(url: string, options: FetchOptions = {}): Promise<Response> {
  const { retries = 2, timeoutMs = 20_000 } = options;
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) await sleep(1500 * attempt);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
          'Accept-Language': 'et-EE,et;q=0.9,en;q=0.8',
        },
        signal: controller.signal,
        redirect: 'follow',
      });
      if (response.status >= 500) throw new Error(`HTTP ${response.status}`);
      if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { fatal: true });
      return response;
    } catch (error) {
      lastError = error;
      if ((error as { fatal?: boolean }).fatal) break;
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error(`Päring ebaõnnestus: ${url} — ${lastError instanceof Error ? lastError.message : lastError}`);
}

/**
 * Viisakas HTTP GET: realistlik User-Agent, timeout ja paar kordust.
 * Päringute vaheline paus tuleb kutsujalt (`sleep`), et järjekord püsiks järjestikune.
 */
export async function fetchHtml(url: string, options: FetchOptions = {}): Promise<string> {
  const { retries = 2, timeoutMs = 20_000 } = options;
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) await sleep(1500 * attempt);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'et-EE,et;q=0.9,en;q=0.8',
        },
        signal: controller.signal,
        redirect: 'follow',
      });
      if (response.status >= 500) throw new Error(`HTTP ${response.status}`);
      if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { fatal: true });
      return await response.text();
    } catch (error) {
      lastError = error;
      if ((error as { fatal?: boolean }).fatal) break;
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error(`Päring ebaõnnestus: ${url} — ${lastError instanceof Error ? lastError.message : lastError}`);
}
