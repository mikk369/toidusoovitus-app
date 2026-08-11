/**
 * Parseri- ja robots-testid ilma võrguühenduseta: `npm test -w @toidu/scraper`
 */
import assert from 'node:assert/strict';
import { matchesRule } from './robots.js';
import { classifyCategories, parseDuration, parseIsoDuration, rimiAdapter } from './adapters/rimi.js';
import { pickCuisine, pickMainIngredient, pickMealType, toRecipe } from './adapters/umami.js';

let failures = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  ok  ${name}`);
  } catch (error) {
    failures++;
    console.error(`FAIL  ${name}`);
    console.error(error instanceof Error ? error.message : error);
  }
}

test('robots-muster on seotud tee algusega, mitte suvalise kohaga', () => {
  // See reegel esineb päris saitidel (nt umami.ee) ja ei tohi kogu saiti keelata
  assert.equal(matchesRule('/retseptid/', '/*add-to-cart='), false);
  assert.equal(matchesRule('/toode/?add-to-cart=5', '/*add-to-cart='), true);
});

test('robots-muster: tavaline prefiks', () => {
  assert.equal(matchesRule('/wp-admin/edit.php', '/wp-admin/'), true);
  assert.equal(matchesRule('/retseptid/', '/wp-admin/'), false);
});

test('robots-muster: $ ankurdab lõppu', () => {
  assert.equal(matchesRule('/retseptid/x.php', '/*.php$'), true);
  assert.equal(matchesRule('/retseptid/php-lugu', '/*.php$'), false);
});

test('robots-muster: üksik / keelab kõik', () => {
  assert.equal(matchesRule('/ükskõik', '/'), true);
});

test('parseDuration loeb tunnid ja minutid', () => {
  assert.equal(parseDuration('1h 20min'), 80);
  assert.equal(parseDuration('20min'), 20);
  assert.equal(parseDuration('1h'), 60);
  assert.equal(parseDuration('Küpsetusaeg: 45 min'), 45);
  assert.equal(parseDuration('Keskmine'), null);
});

test('parseIsoDuration loeb ISO 8601 kestuse', () => {
  assert.equal(parseIsoDuration('PT20M'), 20);
  assert.equal(parseIsoDuration('PT1H30M'), 90);
  assert.equal(parseIsoDuration(null), null);
});

test('classifyCategories kaardistab Rimi sildid meie väljadeks', () => {
  const result = classifyCategories(['Retseptid', 'Toidukord', 'Lõunasöök', 'Õhtusöök', 'Linnuliha', 'Aasia']);
  assert.equal(result.mealType, 'lõunasöök'); // esimene sobiv
  assert.equal(result.cuisine, 'aasia');
  assert.equal(result.mainIngredient, 'linnuliha');
});

test('classifyCategories korjab elustiili-sildid', () => {
  const result = classifyCategories(['Vegan', 'Gluteenivaba', 'Köögiviljad']);
  assert.deepEqual(result.lifestyleTags, ['vegan', 'gluteenivaba']);
  assert.equal(result.mainIngredient, 'köögiviljad');
});

test('listing-parser leiab retseptid ja jätab kategoorialingid välja', () => {
  const html = `
    <div class="recipes-item">
      <a href="https://www.rimi.ee/retseptid/kana-wok/12345" class="title"><h4>Kana wok</h4></a>
      <div class="image" data-bg="https://example.com/pilt.jpg"></div>
      <div class="details">20min · Lihtne</div>
    </div>
    <div class="recipes-item">
      <a href="https://www.rimi.ee/retseptid/aasia" class="title"><h4>Aasia</h4></a>
    </div>`;
  const entries = rimiAdapter.parseListingPage(html, 'https://www.rimi.ee/retseptid/ohtusook');
  assert.equal(entries.length, 1);
  assert.equal(entries[0].title, 'Kana wok');
  assert.equal(entries[0].prepTimeMinutes, 20);
  assert.equal(entries[0].difficulty, 'Lihtne');
  assert.equal(entries[0].imageUrl, 'https://example.com/pilt.jpg');
});

test('paginatsioon leiab järgmise lehe', () => {
  const html = '<ul class="pagination"><li><a class="link" href="/retseptid/ohtusook?page=2" rel="next">→</a></li></ul>';
  assert.equal(
    rimiAdapter.getNextPageUrl(html, 'https://www.rimi.ee/retseptid/ohtusook'),
    'https://www.rimi.ee/retseptid/ohtusook?page=2',
  );
  assert.equal(rimiAdapter.getNextPageUrl('<ul class="pagination"></ul>', 'x'), null);
});

test('retsepti-parser loeb JSON-LD-d', () => {
  const html = `<html><head><script type="application/ld+json">${JSON.stringify({
    '@type': 'Recipe',
    name: 'Kana wok',
    image: ['https://example.com/a.jpg'],
    totalTime: 'PT25M',
    recipeCategory: 'Õhtusöök, Linnuliha, Aasia',
    recipeIngredient: ['500 g kanafilee', '2 tk porgand'],
    recipeInstructions: ['Lõika kana.', 'Prae pannil.'],
  })}</script></head><body>
    <ul class="recipe-open__details"><li>Küpsetusaeg: 25min</li><li>Lihtne</li></ul>
  </body></html>`;

  const recipe = rimiAdapter.parseRecipePage(html, 'https://www.rimi.ee/retseptid/kana-wok/12345');
  assert.equal(recipe.title, 'Kana wok');
  assert.equal(recipe.prepTimeMinutes, 25);
  assert.equal(recipe.difficulty, 'Lihtne');
  assert.equal(recipe.cuisine, 'aasia');
  assert.equal(recipe.mainIngredient, 'linnuliha');
  assert.equal(recipe.mealType, 'õhtusöök');
  assert.deepEqual(recipe.ingredients, ['500 g kanafilee', '2 tk porgand']);
  assert.equal(recipe.instructions, 'Lõika kana.\n\nPrae pannil.');
});

// --- Umami (WP REST API) ---

test('Umami: põhiroa kursused annavad õhtusöögi', () => {
  assert.equal(pickMealType(['pearoad', 'taimetoidud']), 'õhtusöök');
  assert.equal(pickMealType(['kala ja mereannid']), 'õhtusöök');
  // "Taimetoidud" üksinda on ikkagi põhiroog
  assert.equal(pickMealType(['taimetoidud']), 'õhtusöök');
});

test('Umami: magustoit ja suupiste ei lähe õhtusöögiks', () => {
  assert.equal(pickMealType(['magustoidud', 'koogid']), 'magustoit');
  assert.equal(pickMealType(['suupisted', 'taimetoidud']), 'suupiste');
  assert.equal(pickMealType(['joogid']), 'jook');
  assert.equal(pickMealType([]), null);
});

test('Umami: köögist eelistatakse täpsemat piirkonnale', () => {
  assert.equal(pickCuisine(['euroopa', 'itaalia']), 'itaalia');
  assert.equal(pickCuisine(['aasia']), 'aasia');
  assert.equal(pickCuisine(['vahemeremaad']), 'vahemeri'); // ühtlustatud Rimi sõnavaraga
  assert.equal(pickCuisine([]), null);
});

test('Umami: põhikomponent tuletatakse kursusest', () => {
  assert.equal(pickMainIngredient(['liharoad']), 'liha');
  assert.equal(pickMainIngredient(['kala ja mereannid']), 'kala');
  assert.equal(pickMainIngredient(['magustoidud']), null);
});

test('Umami: API-vastusest saab retsepti', () => {
  const post = {
    link: 'https://umami.ee/kiire-vokk/',
    title: { rendered: 'Kiire vokk &#8211; bok choy&#039;ga' },
    _embedded: {
      'wp:featuredmedia': [{ source_url: 'https://umami.ee/pilt.jpg' }],
      'wp:term': [
        [{ taxonomy: 'course', name: 'Pearoad' }, { taxonomy: 'course', name: 'Taimetoidud' }],
        [{ taxonomy: 'cuisine', name: 'Aasia' }],
        [{ taxonomy: 'ingredient', name: 'bok choy' }, { taxonomy: 'ingredient', name: 'sojakastet' }],
      ],
    },
  };

  const recipe = toRecipe(post)!;
  assert.equal(recipe.sourceSite, 'umami.ee');
  assert.equal(recipe.title, "Kiire vokk – bok choy'ga"); // HTML-olemid lahti kodeeritud
  assert.equal(recipe.mealType, 'õhtusöök');
  assert.equal(recipe.cuisine, 'aasia');
  assert.equal(recipe.mainIngredient, 'köögiviljad');
  assert.deepEqual(recipe.lifestyleTags, ['taimetoit']);
  assert.deepEqual(recipe.ingredients, ['bok choy', 'sojakastet']);
  assert.equal(recipe.imageUrl, 'https://umami.ee/pilt.jpg');
});

test('Umami: pealkirjata või lingita kirje jäetakse vahele', () => {
  assert.equal(toRecipe({ title: { rendered: 'Ilma lingita' } }), null);
  assert.equal(toRecipe({ link: 'https://umami.ee/x/' }), null);
});

console.log(failures === 0 ? '\nKõik testid läbitud.' : `\n${failures} test(i) ebaõnnestus.`);
process.exit(failures === 0 ? 0 : 1);
