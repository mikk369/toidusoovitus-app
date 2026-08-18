/**
 * Loeb repo juurest `.env` faili (AUTH_PASSWORD_HASH, SESSION_SECRET, DATABASE_URL).
 * Teeki pole vaja ja juba seatud muutujaid ei kirjutata üle — nii võidab
 * pm2/süsteemi keskkond alati faili.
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
