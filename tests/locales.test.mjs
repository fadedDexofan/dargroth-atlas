import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveLocale, translator } from '../web/src/locales.js';
import { supplies } from '../web/src/supplies.js';
import { itemSearch, normalizeName } from '../web/src/item-search.js';

const data = (name) => JSON.parse(readFileSync('web/data/v0.4/' + name + '.json', 'utf8'));

test('default language, unsupported requests, regional codes and missing labels', () => {
  for (const request of [null, '', 'en', 'en-GB', 'fr', '../../test', 'constructor'])
    assert.equal(resolveLocale(request), 'en');
  for (const request of ['ru', 'ru_RU', 'RU-ru']) assert.equal(resolveLocale(request), 'ru');
  const translate = translator({ Found: data('ru').Found, Empty: ' ', Bad: [] });
  assert.equal(translate('Found'), data('ru').Found);
  for (const msg of ['Empty', 'Bad', 'Missing', 'constructor']) assert.equal(translate(msg), msg);
});

test('all Live counter IDs map to fixed pin slots in both languages', () => {
  const source = readFileSync('companion/Journal.cs', 'utf8');
  assert.doesNotMatch(source, /\p{Script=Cyrillic}/u);
  const ids = [...source.matchAll(/Count\("([a-zA-Z]+)"/g)].map((m) => m[1]);
  const expected = [
    'weight',
    'coins',
    'lockpicks',
    'bandages',
    'surgicalKitUses',
    'crowbarUses',
    'days',
  ];
  assert.deepEqual(ids, expected);
  const tr = translator(data('ru'));
  for (const [slot, id] of ids.entries()) {
    const rows = supplies({ [id]: 0 });
    assert.equal(rows[0].slot, slot);
    const localized = tr(rows[0].label);
    assert.notEqual(localized, rows[0].label);
    assert.deepEqual(supplies({ [localized]: 0 }), []);
    assert.deepEqual(supplies({ [id]: 0, [localized]: 11 }), rows);
  }

  assert.deepEqual(supplies({ coins: NaN, weight: null, days: 2 }), [
    { slot: 6, label: 'Days', value: 2 },
  ]);
});

test('all available game language names resolve to the item ID without changing the label', () => {
  const names = data('item-names');
  const items = Object.values(data('items')).flat();
  assert.equal(Object.keys(names).length, 14);
  assert.equal(items.length, 168);
  for (const row of items) {
    const key = row.key ?? row.id;
    const index = itemSearch(row, names);
    assert.equal(row.name, names.en[key]);
    for (const pack of Object.values(names)) {
      if (pack[key]) assert.ok(index.includes(normalizeName(pack[key])));
    }
  }

  assert.equal(normalizeName('Cédric’s'), "cedric's");
});

test('all indexed item names are usable for search, including loot outside the equipment guide', () => {
  const packs = data('item-names');
  const keys = Object.keys(packs.en);
  assert.equal(keys.length, 283);
  const scene = new Set(data('prefills').flatMap((tier) => Object.values(tier).flat()));
  for (const key of scene) {
    assert.ok(packs.en[key] && packs.ru[key], key);
  }

  for (const [language, pack] of Object.entries(packs)) {
    assert.equal(Object.keys(pack).length, language === 'hu' ? 275 : keys.length);
    for (const key of scene) assert.ok(pack[key], language + ' ' + key);
    for (const [key, label] of Object.entries(pack)) {
      assert.ok(Object.hasOwn(packs.en, key), key);
      assert.ok(label.trim() && label === label.trim(), key);
      assert.doesNotMatch(label, /\s{2}|[\r\n<>\uFFFD]/u);
      assert.ok(itemSearch({ id: key }, packs).includes(normalizeName(label)), language + ' ' + key);
    }
  }
});
