#!/usr/bin/env node
/**
 * Prisma CLI ümbris: `node scripts/prisma.mjs migrate deploy`
 *
 * Ainus ülesanne on anda Prismale absoluutne DATABASE_URL (vt scripts/db-url.mjs)
 * ja luua `db/` kaust, kui seda veel pole — muidu kirjutaks Prisma baasi valesse
 * kohta või kukuks esimesel käivitusel.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { databaseFileFrom, loadEnvFile, repoRoot, resolveDatabaseUrl } from './db-url.mjs';

loadEnvFile();
const url = resolveDatabaseUrl();

if (url.startsWith('file:')) {
  fs.mkdirSync(path.dirname(databaseFileFrom(url)), { recursive: true });
}

const result = spawnSync(
  'npx',
  ['prisma', ...process.argv.slice(2), '--schema', path.join(repoRoot, 'packages/db/prisma/schema.prisma')],
  { stdio: 'inherit', cwd: repoRoot, shell: process.platform === 'win32', env: { ...process.env, DATABASE_URL: url } },
);

process.exit(result.status ?? 1);
