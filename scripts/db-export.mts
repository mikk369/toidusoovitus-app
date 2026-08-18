/**
 * Valmistab lokaalsest baasist serverisse laadimiseks puhta koopia:
 * ainult retseptid, ilma hinnangute, profiili ja soovituste ajaloota.
 *
 *   npm run db:export                  # -> db/upload/recipes.db
 *   npm run db:export -- --out=/tmp/x.db
 *
 * Miks ilma hinnanguteta: serveris on sinu päris hinnangud ja õpitud kaalud.
 * Serveris `npm run db:import` liidab siit ainult retseptid ja jätab need alles.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient, databaseFile, prisma } from '@toidu/db';

const args = process.argv.slice(2);
const outArg = args.find((a) => a.startsWith('--out='))?.slice('--out='.length);
const repoRoot = path.resolve(import.meta.dirname, '..');
const outFile = path.resolve(repoRoot, outArg ?? path.join('db', 'upload', 'recipes.db'));

async function main() {
  if (!fs.existsSync(databaseFile)) {
    throw new Error(`Andmebaasi ei leitud: ${databaseFile}`);
  }

  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  // VACUUM INTO nõuab, et sihtfaili veel poleks.
  for (const suffix of ['', '-journal', '-wal', '-shm']) {
    fs.rmSync(`${outFile}${suffix}`, { force: true });
  }

  const recipes = await prisma.recipe.count();

  // VACUUM INTO teeb järjepideva koopia ka siis, kui API samal ajal jookseb.
  await prisma.$executeRawUnsafe(`VACUUM INTO '${outFile.replace(/'/g, "''")}'`);

  // Isiklikud andmed koopiast välja — serverisse läheb ainult retseptide kataloog.
  const copy = new PrismaClient({ datasources: { db: { url: `file:${outFile}` } } });
  try {
    await copy.suggestion.deleteMany();
    await copy.rating.deleteMany();
    await copy.userProfile.deleteMany();
    await copy.$executeRawUnsafe('VACUUM');
  } finally {
    await copy.$disconnect();
  }

  const sizeMb = (fs.statSync(outFile).size / 1024 / 1024).toFixed(1);
  console.log(`Valmis: ${outFile}`);
  console.log(`  ${recipes} retsepti, ${sizeMb} MB`);
  console.log('\nJärgmine samm: laadi see FTP-ga serverisse faili nimega');
  console.log('  <repo>/db/incoming.db');
  console.log('ja jooksuta serveris: npm run db:import');
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
