/**
 * Lihtne testikomplekt ilma testiraamistikuta: `npm test -w @toidu/recommender`
 */
import assert from 'node:assert/strict';
import { featuresOf, prepTimeBucket } from './features.js';
import { NEUTRAL_WEIGHT, scoreRecipe, updateWeightsForRecipe } from './index.js';
import { recommend } from './recommend.js';
import type { RecipeLike } from './types.js';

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

const kanaWok: RecipeLike = {
  id: 'a',
  title: 'Kana wok',
  cuisine: 'aasia',
  mainIngredient: 'kana',
  difficulty: 'Lihtne',
  prepTimeMinutes: 25,
  lifestyleTags: '["gluteenivaba"]',
};

const seaprae: RecipeLike = {
  id: 'b',
  title: 'Seapraad',
  cuisine: 'eesti',
  mainIngredient: 'sealiha',
  difficulty: 'Keskmine',
  prepTimeMinutes: 120,
};

test('prepTimeBucket jaotab aja vahemikesse', () => {
  assert.equal(prepTimeBucket(15), '0-20');
  assert.equal(prepTimeBucket(21), '21-40');
  assert.equal(prepTimeBucket(60), '41-60');
  assert.equal(prepTimeBucket(90), '60+');
  assert.equal(prepTimeBucket(null), null);
});

test('featuresOf teeb tunnusvõtmed', () => {
  assert.deepEqual(featuresOf(kanaWok), [
    'cuisine:aasia',
    'mainIngredient:kana',
    'difficulty:lihtne',
    'prepTime:21-40',
    'lifestyle:gluteenivaba',
  ]);
});

test('tundmatu profiil annab neutraalse skoori', () => {
  assert.equal(scoreRecipe(kanaWok, {}), NEUTRAL_WEIGHT);
});

test('meeldimine tõstab skoori, mittemeeldimine langetab', () => {
  const liked = updateWeightsForRecipe({}, kanaWok, true);
  assert.ok(scoreRecipe(kanaWok, liked) > NEUTRAL_WEIGHT);
  const disliked = updateWeightsForRecipe({}, kanaWok, false);
  assert.ok(scoreRecipe(kanaWok, disliked) < NEUTRAL_WEIGHT);
});

test('kaalud jäävad vahemikku 0..1', () => {
  let weights = {};
  for (let i = 0; i < 50; i++) weights = updateWeightsForRecipe(weights, kanaWok, true);
  assert.equal(weights['cuisine:aasia' as keyof typeof weights], 1);
  for (let i = 0; i < 100; i++) weights = updateWeightsForRecipe(weights, kanaWok, false);
  assert.equal(weights['cuisine:aasia' as keyof typeof weights], 0);
});

test('ekspluateerimine valib kõrgeima skooriga retsepti', () => {
  const weights = updateWeightsForRecipe({}, kanaWok, true);
  const result = recommend([kanaWok, seaprae], weights, {
    exploreRate: 0,
    minTopSize: 1,
    random: () => 0,
  });
  assert.equal(result?.recipe.id, 'a');
  assert.equal(result?.explore, false);
});

test('avastamise haru valib väljastpoolt topi', () => {
  const weights = updateWeightsForRecipe({}, kanaWok, true);
  const result = recommend([kanaWok, seaprae], weights, {
    exploreRate: 1,
    minTopSize: 1,
    random: () => 0,
  });
  assert.equal(result?.recipe.id, 'b');
  assert.equal(result?.explore, true);
});

test('hiljuti pakutud retseptid jäetakse vahele', () => {
  const result = recommend([kanaWok, seaprae], {}, {
    excludeIds: ['a'],
    exploreRate: 0,
    minTopSize: 1,
    random: () => 0,
  });
  assert.equal(result?.recipe.id, 'b');
});

test('kui kõik on hiljuti pakutud, siis siiski soovitatakse midagi', () => {
  const result = recommend([kanaWok], {}, { excludeIds: ['a'] });
  assert.equal(result?.recipe.id, 'a');
});

test('tühi andmebaas annab null', () => {
  assert.equal(recommend([], {}), null);
});

console.log(failures === 0 ? '\nKõik testid läbitud.' : `\n${failures} test(i) ebaõnnestus.`);
process.exit(failures === 0 ? 0 : 1);
