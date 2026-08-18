/**
 * Liidab FTP-ga üles laaditud retseptibaasi elavasse andmebaasi.
 *
 *   npm run db:import                    # db/incoming.db -> elav baas
 *   npm run db:import -- --file=db/x.db
 *   npm run db:import -- --replace       # asenda kogu baas (hinnangud kaovad!)
 *   npm run db:import -- --dry-run
 *
 * Vaikimisi liidetakse ainult `Recipe`-kirjed, võtmeks `sourceUrl`. Hinnangud,
 * õpitud kaalud ja soovituste ajalugu jäävad puutumata — seepärast tohib seda
 * jooksutada nii tihti kui tahad.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient, databaseFile, prisma } from '@toidu/db';

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const value = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

const repoRoot = path.resolve(import.meta.dirname, '..');
const sourceFile = path.resolve(repoRoot, value('file') ?? path.join('db', 'incoming.db'));
const dryRun = flag('dry-run');

/** Kirjutatavad väljad — id, scrapedAt ja seosed jäävad sihtbaasi omaks. */
const FIELDS = [
  'sourceSite',
  'title',
  'imageUrl',
  'prepTimeMinutes',
  'difficulty',
  'mealType',
  'cuisine',
  'mainIngredient',
  'lifestyleTags',
  'ingredients',
  'instructions',
] as const;

async function replaceWholeDatabase() {
  const backup = `${databaseFile}.backup-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  console.log(`Varukoopia: ${backup}`);
  if (dryRun) return console.log('--dry-run: midagi ei kirjutatud.');

  await prisma.$disconnect();
  fs.copyFileSync(databaseFile, backup);
  fs.copyFileSync(sourceFile, databaseFile);
  for (const suffix of ['-journal', '-wal', '-shm']) {
    fs.rmSync(`${databaseFile}${suffix}`, { force: true });
  }
  console.log('Kogu andmebaas asendatud.');
}

async function mergeRecipes() {
  const incoming = new PrismaClient({ datasources: { db: { url: `file:${sourceFile}` } } });
  let added = 0;
  let updated = 0;

  try {
    const recipes = await incoming.recipe.findMany();
    console.log(`Sisendfailis ${recipes.length} retsepti.`);

    for (const recipe of recipes) {
      const data = Object.fromEntries(FIELDS.map((f) => [f, recipe[f]]));
      const existing = await prisma.recipe.findUnique({
        where: { sourceUrl: recipe.sourceUrl },
        select: { id: true },
      });

      if (existing) updated += 1;
      else added += 1;

      if (dryRun) continue;

      await prisma.recipe.upsert({
        where: { sourceUrl: recipe.sourceUrl },
        update: data,
        create: { ...data, sourceUrl: recipe.sourceUrl, scrapedAt: recipe.scrapedAt },
      });
    }
  } finally {
    await incoming.$disconnect();
  }

  const total = await prisma.recipe.count();
  console.log(`${dryRun ? '--dry-run: ' : ''}lisatud ${added}, uuendatud ${updated}. Kokku baasis ${total} retsepti.`);
  if (!dryRun) console.log('Hinnangud, kaalud ja soovituste ajalugu jäid puutumata.');
}

async function main() {
  if (!fs.existsSync(sourceFile)) {
    throw new Error(
      `Sisendfaili ei leitud: ${sourceFile}\n` +
        'Tee lokaalselt `npm run db:export` ja laadi tulemus FTP-ga siia.',
    );
  }
  console.log(`Sisend : ${sourceFile}`);
  console.log(`Sihtmärk: ${databaseFile}\n`);

  if (flag('replace')) await replaceWholeDatabase();
  else await mergeRecipes();
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
