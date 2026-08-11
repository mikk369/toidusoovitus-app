#!/usr/bin/env node
/**
 * Käsitsi käivitatav scraper (plaani p. 3.4):
 *
 *   npm run scrape -- --site=rimi --category=ohtusook
 *   npm run scrape -- --site=rimi --all-categories
 *   npm run scrape -- --site=rimi --category=ohtusook --pages=1 --limit=5 --dry-run
 */
import { prisma } from '@toidu/db';
import { adapters, getAdapter } from './adapters/index.js';
import { checkSite, printCheck } from './check.js';
import { scrapeCategory, type ScrapeStats } from './scrape.js';
import { knownSourceUrls } from './store.js';

interface Args {
  site: string;
  category?: string;
  check?: string;
  allCategories: boolean;
  pages: number;
  limit?: number;
  delayMs: number;
  dryRun: boolean;
  skipDetails: boolean;
  skipExisting: boolean;
  help: boolean;
}

function parseArgs(argv: string[]): Args {
  const args: Args = {
    site: 'rimi',
    allCategories: false,
    pages: 50,
    delayMs: 1500,
    dryRun: false,
    skipDetails: false,
    skipExisting: false,
    help: false,
  };

  for (const raw of argv) {
    const [key, value] = raw.replace(/^--/, '').split('=');
    switch (key) {
      case 'site':
        args.site = value ?? args.site;
        break;
      case 'category':
        args.category = value;
        break;
      case 'check':
        args.check = value;
        break;
      case 'all-categories':
        args.allCategories = value !== 'false';
        break;
      case 'pages':
        args.pages = Number(value) || args.pages;
        break;
      case 'limit':
        args.limit = Number(value) || undefined;
        break;
      case 'delay':
        args.delayMs = Number(value) ?? args.delayMs;
        break;
      case 'dry-run':
        args.dryRun = value !== 'false';
        break;
      case 'skip-details':
        args.skipDetails = value !== 'false';
        break;
      case 'skip-existing':
        args.skipExisting = value !== 'false';
        break;
      case 'help':
      case 'h':
        args.help = true;
        break;
      default:
        if (raw.startsWith('--')) console.warn(`Tundmatu argument: ${raw}`);
    }
  }
  return args;
}

function printHelp() {
  console.log(`
Retseptide scraper

Kasutus:
  npm run scrape -- --site=rimi --category=ohtusook
  npm run scrape -- --site=rimi --all-categories

Argumendid:
  --check=<url>        Uue saidi eelkontroll (plaani p. 5.1), ei kirjuta andmebaasi
  --site=<nimi>        Sait, mida kraapida. Valikud: ${Object.keys(adapters).join(', ')}
  --category=<nimi>    Üks kategooria
  --all-categories     Kõik adapteri vaikimisi kategooriad
  --pages=<n>          Mitu listing-lehte maksimaalselt läbida (vaikimisi 50)
  --limit=<n>          Maksimaalne retseptide arv kategooria kohta
  --delay=<ms>         Paus päringute vahel (vaikimisi 1500)
  --dry-run            Näita, mida kraabitaks, aga ära kirjuta andmebaasi
  --skip-details       Ära lae retsepti alalehte (ainult listingu andmed)
  --skip-existing      Jäta vahele retseptid, mis on juba andmebaasis
  --help               Näita seda abi
`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  if (args.check) {
    printCheck(await checkSite(args.check));
    return;
  }

  const adapter = getAdapter(args.site);
  const categories = args.allCategories
    ? adapter.defaultCategories
    : [args.category ?? adapter.defaultCategories[0]];

  console.log(`Sait: ${adapter.siteName}`);
  console.log(`Kategooriad: ${categories.join(', ')}`);
  console.log(`Paus päringute vahel: ${args.delayMs} ms${args.dryRun ? ' | DRY RUN (ei kirjuta andmebaasi)' : ''}`);

  const skipExisting = args.skipExisting ? await knownSourceUrls(adapter.siteName) : undefined;
  const totals: ScrapeStats = { pages: 0, found: 0, created: 0, updated: 0, skipped: 0, errors: [] };

  for (const category of categories) {
    console.log(`\n=== ${category} ===`);
    try {
      const stats = await scrapeCategory({
        adapter,
        category,
        maxPages: args.pages,
        delayMs: args.delayMs,
        dryRun: args.dryRun,
        limit: args.limit,
        skipDetails: args.skipDetails,
        skipExisting,
      });
      totals.pages += stats.pages;
      totals.found += stats.found;
      totals.created += stats.created;
      totals.updated += stats.updated;
      totals.skipped += stats.skipped;
      totals.errors.push(...stats.errors);
    } catch (error) {
      console.error(`Kategooria "${category}" ebaõnnestus: ${(error as Error).message}`);
      totals.errors.push({ url: category, message: (error as Error).message });
    }
  }

  console.log('\n--- Kokkuvõte ---');
  console.log(`Lehti läbitud:      ${totals.pages}`);
  console.log(`Retsepte leitud:    ${totals.found}`);
  console.log(`Uusi salvestatud:   ${totals.created}`);
  console.log(`Uuendatud:          ${totals.updated}`);
  console.log(`Vahele jäetud:      ${totals.skipped}`);
  console.log(`Vigu:               ${totals.errors.length}`);
  for (const error of totals.errors.slice(0, 10)) {
    console.log(`  ! ${error.url}: ${error.message}`);
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
