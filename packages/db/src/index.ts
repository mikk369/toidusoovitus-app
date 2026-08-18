import './env.js'; // .env repo juurest — nii api, scraper kui prisma näevad sama baasi
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';

export * from '@prisma/client';
export { PrismaClient };

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * SQLite-fail elab alati siin: packages/db/prisma/dev.db.
 * Anname absoluutse tee kaasa, et scraper/api saaks jookseda ükskõik millisest kaustast.
 */
export const databaseFile = path.resolve(here, '..', 'prisma', 'dev.db');
export const databaseUrl =
  process.env.DATABASE_URL && !process.env.DATABASE_URL.startsWith('file:./')
    ? process.env.DATABASE_URL
    : `file:${databaseFile}`;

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
