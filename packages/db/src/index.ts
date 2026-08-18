import './env.js'; // .env repo juurest — nii api, scraper kui prisma näevad sama baasi
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';

export * from '@prisma/client';
export { PrismaClient };

const here = path.dirname(fileURLToPath(import.meta.url));

/** Repo juur: packages/db/src -> packages/db -> packages -> juur. */
const repoRoot = path.resolve(here, '..', '..', '..');

/**
 * Andmebaas elab repo juures kaustas `db/`, mitte `packages/db/prisma/` sees.
 * Nii saab kraabitud baasi serverisse FTP-ga üles laadida (`db/` on .gitignore-s,
 * seega `git pull` ei kirjuta seda kunagi üle).
 *
 * Teeviisid:
 *   - määramata          -> <repo>/db/toidu.db
 *   - `file:./db/x.db`   -> repo juure suhtes (sama .env töötab igal masinal)
 *   - `file:/abs/x.db`   -> nii nagu kirjas
 *   - muu (nt postgres)  -> muutmata edasi
 *
 * NB: sama loogika on failis `scripts/db-url.mjs`, sest Prisma CLI ei käi siit
 * läbi ja lahendaks suhtelise tee skeemi kausta (packages/db/prisma) suhtes.
 */
export const defaultDatabaseFile = path.resolve(repoRoot, 'db', 'toidu.db');

function resolveDatabaseUrl(raw: string | undefined): string {
  if (!raw) return `file:${defaultDatabaseFile}`;
  if (!raw.startsWith('file:')) return raw;

  const filePath = raw.slice('file:'.length);
  if (path.isAbsolute(filePath)) return raw;
  return `file:${path.resolve(repoRoot, filePath)}`;
}

export const databaseUrl = resolveDatabaseUrl(process.env.DATABASE_URL);

/** Absoluutne tee SQLite-failini (nt `/api/health` näitab seda). */
export const databaseFile = databaseUrl.startsWith('file:')
  ? databaseUrl.slice('file:'.length)
  : databaseUrl;

let client: PrismaClient | undefined;

/** Üks jagatud Prisma klient protsessi kohta (Vite/tsx hot-reload ei tekita uusi ühendusi). */
export function getPrisma(): PrismaClient {
  const g = globalThis as typeof globalThis & { __toiduPrisma?: PrismaClient };
  if (g.__toiduPrisma) return g.__toiduPrisma;
  client ??= new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  g.__toiduPrisma = client;
  return client;
}

export const prisma = getPrisma();

// --- Abifunktsioonid JSON-stringidena hoitavate väljade jaoks (vt plaani p. 2) ---

export function parseJsonArray(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function stringifyJsonArray(value: string[] | null | undefined): string | null {
  if (!value || value.length === 0) return null;
  return JSON.stringify(value);
}

export function parseWeights(value: string | null | undefined): Record<string, number> {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>)
        .filter(([, v]) => typeof v === 'number' && Number.isFinite(v))
        .map(([k, v]) => [k, v as number]),
    );
  } catch {
    return {};
  }
}
