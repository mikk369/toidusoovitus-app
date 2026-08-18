/**
 * Loeb repo juurest `.env` faili (DATABASE_URL, AUTH_PASSWORD_HASH, SESSION_SECRET).
 *
 * Elab `@toidu/db` sees, sest kõik protsessid — api, scraper, testid — käivad
 * sellest paketist läbi; nii ei saa juhtuda, et scraper kirjutab ühte baasi ja
 * api loeb teist. Teeki pole vaja ja juba seatud muutujaid ei kirjutata üle,
 * seega pm2/süsteemi keskkond võidab alati faili.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const envFile = path.resolve(here, '..', '..', '..', '.env');

if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const index = trimmed.indexOf('=');
    if (index < 1) continue;

    const key = trimmed.slice(0, index).trim();
    if (process.env[key] !== undefined) continue;

    process.env[key] = trimmed
      .slice(index + 1)
      .trim()
      .replace(/^(['"])(.*)\1$/s, '$2');
  }
}
