import assert from 'node:assert/strict';
import { test } from 'vitest';
import type { Equipment, Row } from '#atlas/catalog';
import { additionalItems, itemCategory, itemGuide, itemMeasures, scenePickup } from '#atlas/item-guide';
import { normalizeName } from '#atlas/item-search';
import names from '../web/data/v0.4/item-names.json' with { type: 'json' };
import source from '../web/data/v0.4/items.json' with { type: 'json' };
import prefills from '../web/data/v0.4/prefills.json' with { type: 'json' };

const equipment: Equipment = {
  ...source,
  recipes: source.recipes.map(({ cost, ...recipe }) => ({
    ...recipe,
    cost: cost.map(([material, count]) => {
      assert.ok(material !== undefined && count !== undefined);
      return [material, count];
    }),
  })),
};
const extra = additionalItems(equipment, names, 'en');
const catalog = itemGuide(equipment, extra);

test('the catalog covers every translated key and preserves each separate armor ID', () => {
  const all = catalog.groups.get('all');
  assert.ok(all);
  assert.deepEqual(new Set(all.map((item) => item.key ?? item.id)), new Set(Object.keys(names.en)));
  assert.equal(extra.length, 183);
  assert.equal(all.length, 348);
  assert.equal(new Set(all.map((item) => item.id)).size, all.length);
  assert.deepEqual(catalog.groups.get('armor'), equipment.armor);
  const traps = all.filter((item) => item.name === 'Trap');
  assert.deepEqual(new Set(traps.map((item) => item.id)), new Set(['trap_bear', 'trap_usual']));
  assert.ok(catalog.duplicates.has('Trap'));
});

test('only item IDs with consistent scene definitions have size and weight, including zero', () => {
  const expected = {
    key_bronze: ['XS', 0],
    key_gold: ['XS', 0],
    key_mechanics: ['XS', 0],
    key_metal: ['XS', 0],
    key_usual: ['XS', 0],
    book_ancient: ['S', 0],
    note_bloody: ['S', 0],
    note_diary_page: ['S', 0],
    note_usual: ['S', 0],
    lamp_vladiora: ['S', 0.6],
    lamp_white: ['S', 0.6],
    lamp_yellow: ['S', 0.6],
    trap_bear: ['M', 0.5],
  };
  const facts = extra.flatMap(({ id }) => {
    const measures = itemMeasures(id);
    return measures ? [[id, [measures.size, measures.weight]]] : [];
  });
  assert.deepEqual(Object.fromEntries(facts), expected);
  assert.equal(itemMeasures('lamp_unknown'), undefined);
  assert.equal(itemMeasures('trap_usual'), undefined);
});

test('a plan describes its enhancement without adding another item', () => {
  const plans = catalog.groups.get('recipes');
  assert.ok(plans);
  assert.equal(plans.length, equipment.recipes.length);
  for (const recipe of equipment.recipes) {
    assert.ok(plans.some((item) => item.id === recipe.id && itemCategory(item) === 'effect'));
    assert.deepEqual(catalog.plans.get(recipe.id), recipe);
    assert.equal(catalog.items.filter((t) => t.id === recipe.id).length, 1);
  }
});

test('every extra item is searchable by key and every available game translation in either interface language', () => {
  const dictionaries: Record<string, Record<string, string>> = names;
  for (const language of ['en', 'ru']) {
    const rows = additionalItems(equipment, dictionaries, language);
    const localized = dictionaries[language];
    assert.ok(localized);
    assert.equal(rows.length, extra.length);
    for (const item of rows) {
      assert.equal(item.name, localized[item.id]);
      assert.ok(item.search.includes(normalizeName(item.id)), item.id);
      for (const [locale, labels] of Object.entries(dictionaries)) {
        const label = labels[item.id];
        if (label) assert.ok(item.search.includes(normalizeName(label)), locale + ' ' + item.id);
      }
    }
  }
});

test('known container items are accessible under their own IDs and browsing categories', () => {
  const ids = new Set(catalog.items.map((item) => item.id));
  for (const tier of prefills) {
    for (const entries of Object.values(tier)) for (const id of entries) if (id) assert.ok(ids.has(id), id);
  }
  for (const [key, group] of Object.entries({
    item_coin: 'other',
    lamp_white: 'light',
    key_gold: 'key',
    weapon_shield_505ATL: 'shield',
    legendary_crossbow: 'weapon',
    grindstone_usual: 'tool',
    note_usual: 'reading',
    bottle_usual: 'supply',
  }))
    assert.ok(
      catalog.groups.get(group)?.some((item) => item.id === key),
      key,
    );
});

test('scene pickups require the right tier, layer, active transform and matching component', () => {
  const note: Row = [11, 0, 0, 0, 'Note', 1, 1, 'Note', '', 235331];
  assert.deepEqual(scenePickup(0, note), ['note_bloody']);
  assert.equal(scenePickup(1, note), undefined);
  assert.equal(scenePickup(4, note), undefined);
  assert.equal(scenePickup(0, [10, 0, 0, 0, '', 1, 1, 'PaladinArmoryPageAction', '', 235331]), undefined);
  assert.equal(scenePickup(0, [22, 0, 0, 0, '', 1, 1, 'Note', '', 235331]), undefined);
  assert.equal(scenePickup(0, [11, 0, 0, 0, '', 1, 1, 'Key', '', 235331]), undefined);
  assert.equal(scenePickup(0, [11, 0, 0, 0, '', 1, 0, 'Note', '', 235331]), undefined);
  assert.equal(scenePickup(0, [11, 0, 0, 0, '', 1, 1, 'Note', '', '235331']), undefined);
  assert.deepEqual(scenePickup(0, [11, 0, 0, 0, '', 1, 1, 'Key', '', 213224]), ['key_bronze', 'body']);
  assert.equal(scenePickup(2, [22, 0, 0, 0, '', 1, 1, 'Note', '', 332410]), undefined);
  assert.equal(scenePickup(2, [11, 0, 0, 0, '', 1, 1, 'CruelController', '', 332410]), undefined);
  assert.deepEqual(scenePickup(2, [22, 0, 0, 0, '', 1, 1, 'CruelController', '', 332410]), ['note_bloody', 'creature']);
});
