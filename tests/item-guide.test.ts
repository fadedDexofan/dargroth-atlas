import assert from 'node:assert/strict';
import { test } from 'vitest';
import type { Equipment, Row } from '#atlas/catalog';
import { readGuides } from '#atlas/guide-data';
import { additionalItems, itemCategory, itemGuide, itemMeasures, scenePickup } from '#atlas/item-guide';
import { normalizeName } from '#atlas/item-search';
import guides from '../web/data/v0.4/guides.json' with { type: 'json' };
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

const dimensions = readGuides(guides).items;
const measures = (id: string) => itemMeasures(dimensions.get(id), (key) => key, String);

test('the 13 scene definitions retain their exact sizes and weights, including zero', () => {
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
  for (const [key, [size, weight]] of Object.entries(expected)) {
    assert.deepEqual(dimensions.get(key), { sizes: [size], weights: [weight] }, key);
    assert.equal(measures(key), `Weight ${weight} · Size ${size}`, key);
  }
});

test('all measured IDs have cards, without inheriting dimensions from another variant', () => {
  const measured = extra.filter((item) => dimensions.has(item.id));
  assert.equal(measured.length, 171);
  assert.deepEqual(new Set(measured.map((item) => item.id)), new Set(dimensions.keys()));
  for (const id of ['lamp_unknown', 'trap_usual', 'lamp_blue', 'lamp_usual', 'BagOfCoins', 'water']) {
    assert.equal(dimensions.get(id), undefined, id);
    assert.equal(measures(id), '', id);
  }
  assert.equal(measures('item_coin'), 'Weight 0 · Size XS');
  assert.equal(measures('ghost_lantern'), 'Weight 0.5 · Size S');
  assert.equal(measures('lamp_red'), 'Weight 0.6 · Size S');
});

test('dynamic weights are omitted while actual zeroes and discrete alternatives survive', () => {
  const rows = [...dimensions.keys()].map(measures);
  assert.equal(rows.filter((text) => text.startsWith('Size ')).length, 133);
  assert.equal(rows.filter((text) => text.startsWith('Weight 0 · ')).length, 16);
  assert.equal(rows.filter((text) => text.endsWith('Size M or L')).length, 13);
  assert.equal(measures('bone_sharpen'), 'Size S or M');
  for (const id of ['legendary_crossbow', 'ancient_shield_light', 'bottle_usual', 'handtool_pickaxe'])
    assert.match(measures(id), /^Size [SML]$/, id);
  assert.equal(measures('bandage'), 'Weight 0.05 · Size S');
  assert.equal(measures('grindstone_usual'), 'Weight 0.15 or 0.2 · Size S');
});

test('a missing translation keeps the English label, category and measured ID', () => {
  const en = { bone_sharpen: names.en.bone_sharpen };
  assert.throws(() => additionalItems(equipment, { ru: {} }, 'ru'), /Missing English item dictionary/);
  const [bone] = additionalItems(equipment, { en, ru: {} }, 'ru');
  assert.ok(bone);
  assert.equal(bone.name, en.bone_sharpen);
  assert.equal(itemCategory(bone), 'weapon');
  assert.equal(measures(bone.id), 'Size S or M');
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
    bone_sharpen: 'weapon',
    powerful_bone: 'weapon',
    skull_on_bone: 'weapon',
    amulet_darkness_resistance: 'charm',
    handtool_pickaxe: 'tool',
    handtool_shovel: 'tool',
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
