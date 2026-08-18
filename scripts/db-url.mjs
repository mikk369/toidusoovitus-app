/**
 * Lahendab DATABASE_URL-i repo juure suhtes ja annab Prisma CLI-le absoluutse tee.
 *
 * Prisma CLI ei käi `@toidu/db` paketist läbi ja lahendaks suhtelise `file:`-tee
 * skeemi kausta (packages/db/prisma) suhtes — seega korrame siin sama loogikat,
 * mis on failis `packages/db/src/index.ts`.
 */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Loeb repo juure `.env`-i, kirjutamata üle juba seatud muutujaid. */
export function loadEnvFile() {
  const envFile = path.join(repoRoot, '.env');
  if (!fs.existsSync(envFile)) return;

  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const index = trimmed.indexOf('=');
    if (index < 1) continue;

    const key = trimmed.slice(0, index).trim();
    if (process.env[key] !== undefined) continue;

    process.env[key] = trimmed.slice(index + 1).trim().replace(/^(['"])(.*)\1$/s, '$2');
  }
}

export const defaultDatabaseFile = path.join(repoRoot, 'db', 'toidu.db');

export function resolveDatabaseUrl(raw = process.env.DATABASE_URL) {
  if (!raw) return `file:${defaultDatabaseFile}`;
  if (!raw.startsWith('file:')) return raw;

  const filePath = raw.slice('file:'.length);
  return path.isAbsolute(filePath) ? raw : `file:${path.resolve(repoRoot, filePath)}`;
}

/** SQLite-faili absoluutne tee (viskab, kui baas pole SQLite). */
export function databaseFileFrom(url = resolveDatabaseUrl()) {
  if (!url.startsWith('file:')) {
    throw new Error(`See käsk toimib ainult SQLite-baasiga, DATABASE_URL on: ${url}`);
  }
  return url.slice('file:'.length);
}
