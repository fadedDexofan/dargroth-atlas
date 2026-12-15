import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveLocale, translator } from '#atlas/locales';
import { supplies } from '#atlas/supplies';
import { itemSearch, normalizeName } from '#atlas/item-search';

import ru from '../web/data/v0.4/ru.json' with { type: 'json' };
import translations from '../web/data/v0.4/item-names.json' with { type: 'json' };
import guide from '../web/data/v0.4/items.json' with { type: 'json' };
import prefills from '../web/data/v0.4/prefills.json' with { type: 'json' };

const names: Record<keyof typeof translations, Record<string, string>> = translations;

test('default language, unsupported requests, regional codes and missing labels', () => {
  for (const request of [null, '', 'en', 'en-GB', 'fr', '../../test', 'constructor'])
    assert.equal(resolveLocale(request), 'en');
  for (const request of ['ru', 'ru_RU', 'RU-ru']) assert.equal(resolveLocale(request), 'ru');
  const translate = translator({ Found: ru.Found, Empty: ' ', Bad: [] });
  assert.equal(translate('Found'), ru.Found);
  for (const msg of ['Empty', 'Bad', 'Missing', 'constructor']) assert.equal(translate(msg), msg);
});

test('all Live counter IDs map to fixed pin slots in both languages', () => {
  const source = readFileSync('companion/Journal.cs', 'utf8');
  assert.doesNotMatch(source, /\p{Script=Cyrillic}/u);
  const ids = [...source.matchAll(/Count\("([a-zA-Z]+)"/g)].map((m) => m[1]);
  const expected = ['weight', 'coins', 'lockpicks', 'bandages', 'surgicalKitUses', 'crowbarUses', 'days'];
  assert.deepEqual(ids, expected);
  const tr = translator(ru);
  for (const [slot, id] of ids.entries()) {
    const rows = supplies({ [id]: 0 });
    assert.ok(rows[0]);
    assert.equal(rows[0].slot, slot);
    const localized = tr(rows[0].label);
    assert.notEqual(localized, rows[0].label);
    assert.deepEqual(supplies({ [localized]: 0 }), []);
    assert.deepEqual(supplies({ [id]: 0, [localized]: 11 }), rows);
  }

  assert.deepEqual(supplies({ coins: NaN, weight: null, days: 2 }), [{ slot: 6, label: 'Days', value: 2 }]);
});

test('all available game language names resolve to the item ID without changing the label', () => {
  const items: Parameters<typeof itemSearch>[0][] = Object.values(guide).flat();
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
  const keys = Object.keys(names.en);
  assert.equal(keys.length, 283);
  const scene = new Set(prefills.flatMap((tier) => Object.values(tier).flat()));
  for (const key of scene) {
    assert.ok(names.en[key] && names.ru[key], key);
  }

  for (const [language, pack] of Object.entries(names)) {
    assert.equal(Object.keys(pack).length, language === 'hu' ? 275 : keys.length);
    for (const key of scene) assert.ok(pack[key], language + ' ' + key);
    for (const [key, label] of Object.entries(pack)) {
      assert.ok(Object.hasOwn(names.en, key), key);
      assert.ok(label.trim() && label === label.trim(), key);
      assert.doesNotMatch(label, /\s{2}|[\r\n<>\uFFFD]/u);
      assert.ok(itemSearch({ id: key }, names).includes(normalizeName(label)), language + ' ' + key);
    }
  }
});

test('capitalization in every game language preserves the searchable name of each item', () => {
  const missed: string[] = [];
  for (const id of Object.keys(names.en)) {
    const index = itemSearch({ id }, names);
    for (const [lang, pack] of Object.entries(names)) {
      const label = pack[id];
      if (!label) continue;
      for (const query of [label.toLocaleUpperCase(lang), label.toLocaleLowerCase(lang)]) {
        if (!index.includes(normalizeName(query))) missed.push(lang + ' ' + id + ' ' + query);
      }
    }
  }
  assert.equal(missed.length, 0, missed.slice(0, 5).join(', '));
});
