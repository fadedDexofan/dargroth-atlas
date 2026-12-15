import assert from 'node:assert/strict';
import { test } from 'vitest';
import { captions, searchPlaces } from '#atlas/places';
import { translator } from '#atlas/locales';
import { places } from '#tests/geometry-fixture';
import russian from '../web/data/v0.4/ru.json' with { type: 'json' };

const { routes } = places();
const english = translator({});
const ru = translator(russian);

for (const [locale, translate] of [
  ['en', english],
  ['ru', ru],
] as const) {
  const localized = routes.map((tier) => tier.map(([x, z, title]) => [x, z, translate(title)] as const));
  const search = (query: string) => searchPlaces(query, localized, translate, false);
  test(locale + ' finds all named places and steps without duplicate destinations', () => {
    assert.equal(localized.flat().length, 47);
    assert.equal(captions.flat().length, 34);
    let shared = 0;
    for (const [tier, steps] of localized.entries()) {
      for (const [step, [x, z, name]] of steps.entries()) {
        assert.deepEqual(
          search(name).filter((p) => p.tier === tier && p.name === name),
          [{ tier, x, z, name, step }],
        );
      }
    }
    for (const [tier, labels] of captions.entries()) {
      for (const [x, z, title] of labels) {
        const name = translate(title);
        if (locale === 'ru') assert.notEqual(name, title);
        const matches = search(name).filter((p) => p.tier === tier && p.name === name);
        assert.equal(matches.length, 1, name);
        const [match] = matches;
        assert.ok(match);
        if (match.step === null) assert.deepEqual(match, { tier, x, z, name, step: null });
        else {
          // Overlapping map and route names refer to the same landmark. The
          // furthest caption is the Hall of Heroes, about 6.8 m from step 2.
          assert.ok(Math.hypot(match.x - x, match.z - z) < 7, name);
          shared++;
        }
        assert.deepEqual(searchPlaces(name, localized, translate, true), []);
      }
    }
    assert.equal(shared, 9);
    for (const [, , name] of localized.flat()) assert.deepEqual(searchPlaces(name, localized, translate, true), []);
  });

  test(locale + ' distinguishes workshops, collider steps and names at the same coordinates', () => {
    assert.deepEqual(
      search(translate('Workshop'))
        .slice(0, 2)
        .map((p) => p.tier),
      [0, 1],
    );
    assert.equal(search(translate('Collider · prison').replace(' · ', ' '))[0]?.step, 8);
    assert.equal(search(translate('Lift').replace('\u0451', '\u0435'))[0]?.step, 15);
    const boss = search(translate('Three-Headed One'))[0];
    const books = search(translate('Seal the books'))[0];
    assert.ok(boss && books);
    assert.deepEqual([boss.x, boss.z], [books.x, books.z]);
    assert.deepEqual([boss.step, books.step], [8, 14]);
  });
}

test('short fragments, numbers and exact ID searches do not add place rows', () => {
  for (const q of ['', '  ', '2', '205877', '#205877', ' #Hall', '#light-187', 'a', 'a ', '·']) {
    assert.deepEqual(searchPlaces(q, routes, english, false), []);
  }
  assert.equal(searchPlaces("AVALLOR'S TOMB", routes, english, false)[0]?.step, 6);
});

test('a label remains searchable without its route and a matching step keeps its original index', () => {
  assert.deepEqual(searchPlaces('wounded', [], english, false), [
    { tier: 0, x: 66, z: 247, name: 'Wounded warrior', step: null },
  ]);
  assert.deepEqual(searchPlaces('wounded', routes, english, false), [
    { tier: 0, x: 66.25, z: 247.11, name: 'Wounded warrior', step: 2 },
  ]);
});
