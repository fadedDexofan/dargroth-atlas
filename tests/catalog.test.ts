import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { afterAll, test, vi } from 'vitest';
import type { Destination } from '#atlas/catalog';
import { entry } from '#atlas/entry';
import { itemGuide } from '#atlas/item-guide';
import { normalizeName } from '#atlas/item-search';
import { pointTiers } from '#tests/geometry-fixture';
import names from '../web/data/v0.4/item-names.json' with { type: 'json' };
import items from '../web/data/v0.4/items.json' with { type: 'json' };
import prefills from '../web/data/v0.4/prefills.json' with { type: 'json' };
import ru from '../web/data/v0.4/ru.json' with { type: 'json' };

// Load the shipped catalog and language modules against the real scene files.
// Only the browser shell and HTTP transport are substitutes.
const root = new URL('../web/data/v0.4/', import.meta.url);
afterAll(() => vi.unstubAllGlobals());
vi.stubGlobal('location', new URL('https://fadeddexofan.github.io/dargroth-atlas/?lang=ru'));
vi.stubGlobal('NodeFilter', { SHOW_TEXT: 4 });
vi.stubGlobal('document', {
  documentElement: {},
  title: '',
  body: {},
  createTreeWalker: () => ({ nextNode: () => null }),
  querySelectorAll: () => [],
  getElementById: (id: string) => (id === 'language' ? {} : null),
});
vi.stubGlobal('fetch', async (url: URL) => {
  assert.ok(url.href.startsWith(root.href));
  return new Response(await readFile(url, 'utf8'));
});

const catalog = await import('#atlas/catalog');
const labels: Record<string, string> = names.ru;
const guide = itemGuide(catalog.equipment, catalog.extraItems);

test('the Russian catalog adds each missing game key once and keeps other language searches', () => {
  assert.ok(catalog.standalone);
  const missing = new Set(Object.keys(names.en));
  for (const row of [...items.armor, ...items.items]) {
    missing.delete(row.id);
    if ('key' in row) missing.delete(row.key);
  }
  assert.equal(catalog.extraItems.length, missing.size);
  for (const row of catalog.extraItems) {
    assert.ok(missing.delete(row.id), row.id);
    assert.equal(row.name, labels[row.id], row.id);
  }
  assert.equal(missing.size, 0);
  const tool = guide.groups.get('tool')?.find((row) => row.id === 'grindstone_usual');
  assert.ok(tool?.search);
  for (const label of [names.en.grindstone_usual, names.ru.grindstone_usual, names.de.grindstone_usual]) {
    assert.ok(tool.search.includes(normalizeName(label)), label);
  }
});

test('every authored item links once to each original container, with translated counts and conditional loot', () => {
  const points = pointTiers();
  const ids = new Set(guide.items.map((row) => row.id));
  assert.deepEqual(catalog.possibleContainers, new Set([324458]));
  let links = 0;
  for (const [tier, lists] of prefills.entries()) {
    for (const [key, keys] of Object.entries(lists)) {
      const id = Number(key);
      const match = entry(points, tier).find((row) => row[0] === 7 && row[9] === id);
      const marker = entry(catalog.poi, tier).find((row) => row[0] === 7 && row[9] === id);
      assert.ok(match && marker, key);
      const stock = catalog.pointInfo(tier, marker, false).stock;
      assert.ok(stock, key);
      const conditional = tier === 1 && id === 324458;
      assert.equal(stock.source, conditional ? ru['Possible loot'] + ' (9)' : ru['Scene items'], key);
      assert.equal(stock.rows.length, new Set(keys).size, key);
      for (const item of new Set(keys)) {
        assert.ok(ids.has(item), item);
        assert.deepEqual(
          stock.rows.find((row) => row.key === item),
          {
            key: item,
            name: labels[item],
            count: keys.filter((v) => v === item).length,
          },
        );
        const destinations = catalog.itemLocations.get(item);
        assert.ok(destinations, item);
        assert.deepEqual(
          destinations.filter((p) => p[0] === tier && p[4] === id),
          [[tier, match[1], match[2], 7, id]],
        );
        links++;
      }
    }
  }
  assert.equal(links, 92);
  const all = [...catalog.itemLocations.values()].flat();
  assert.equal(all.filter((point) => point[3] === 7).length, links);
  assert.equal(all.length, links + 33);
});

test('the nine relocatable handles lead to taps without claiming a fixed loot location', () => {
  const pairs = [
    [1, 247129, 246273],
    [2, 285344, 283760],
    [2, 325936, 324797],
    [2, 392432, 287591],
    [3, 331112, 329714],
    [3, 361135, 450334],
    [4, 407670, 530790],
    [4, 469229, 311336],
    [4, 525925, 523667],
  ] as const;
  for (const [tier, id, handle] of pairs) {
    const rows = entry(catalog.poi, tier - 1);
    assert.ok(!rows.some((row) => row[9] === handle), String(handle));
    const raw = entry(catalog.interiors, tier - 1).items.find((row) => row[9] === handle);
    const tap = rows.find((row) => row[9] === id);
    assert.ok(raw && tap);
    assert.equal(tap[0], 21);
    assert.equal(tap[7], 'ReservoirTapAction');
    assert.equal(tap[10]?.aliasId, handle);
    for (const term of [raw[8], 'Tap handle', ru['Tap handle'], 'water', names.ru.water.toLowerCase()]) {
      assert.ok(tap[10]?.search?.includes(term), term);
    }
    assert.ok(catalog.pointInfo(tier - 1, tap, false).hint);
    assert.equal(catalog.pointInfo(tier - 1, tap, true).hint, '');
  }
});

test('a handle actually reported by Live is still shown at its observed position', () => {
  catalog.replaceLoot(
    { id: 1, tier: 1, rev: 1, items: [[246273, 1, 2, 3, 'DistilleryReservoirKranHandle']], containers: [] },
    1,
  );
  try {
    const live = entry(catalog.poi, 0).find((row) => row[9] === 'item-246273');
    assert.ok(live);
    assert.equal(live[0], 19);
    assert.equal(live[3], 2);
    assert.equal(live[8], 'DistilleryReservoirKranHandle');
  } finally {
    catalog.replaceLoot(null, 0);
  }
});

test('keys and notes lead once to their actual holder or independent marker on the correct tier', () => {
  // Container.Prefabs takes precedence over a second editor position for the
  // same item. The eight chest links are already covered by the stock test.
  const expected = {
    key_bronze: [[183639, 213224], [], [279996, 476148]],
    key_gold: [[337590], [], [275383, 476146]],
    key_mechanics: [[340961], [256520], [263752]],
    key_metal: [[340956], [260332], [266862, 266863, 462560]],
    key_usual: [[], [245066], [254883]],
    note_diary_page: [[191346, 191347, 191348]],
    note_bloody: [
      [235331, 273725, 275958, 320914],
      [252404, 466309],
      [332410, 354764, 475272],
    ],
    note_usual: [
      [249609, 288000, 299652, 302037, 328895],
      [312173],
      [394978, 429136],
      [313900, 435622, 471544, 474317],
    ],
  };
  let bodies = 0;
  for (const [key, ids] of Object.entries(expected)) {
    const destinations = catalog.itemLocations.get(key);
    assert.ok(destinations, key);
    assert.deepEqual(
      destinations.map(([tier]) => tier),
      ids.flatMap((markers, tier) => markers.map(() => tier)),
    );
    for (const [tier, markers] of ids.entries()) {
      const points: Destination[] = destinations.filter(([index]) => index === tier);
      assert.deepEqual(new Set(points.map((point) => point[4])), new Set(markers));
      for (const [, x, z, group, id] of points) {
        const row = entry(catalog.poi, tier).find((p) => p[0] === group && p[9] === id);
        assert.ok(row && row[6] && row[1] === x && row[2] === z);
        if (group === 7) {
          assert.ok(row[10]?.keys?.includes(key));
          continue;
        }
        assert.equal(group, id === 332410 ? 22 : 11);
        assert.equal(row[7], id === 332410 ? 'CruelController' : key.startsWith('key_') ? 'Key' : 'Note');
        if (row[7] === 'Key') assert.equal(row[4], labels[key]);
        if (row[7] === 'Note') {
          const note = entry(catalog.surveys, tier).notes[id];
          const title = catalog.archiveRows.find(([entryId]) => entryId === note)?.[1];
          assert.ok(title && row[4].includes(title), row[4]);
        }
        if (group === 22) assert.equal(row[4], ru.Cruel);
        assert.equal(catalog.groupAvailable(group, true), false);
        const search = row[10]?.search;
        assert.ok(search?.includes(key), key + ' #' + id);
        for (const dictionary of Object.values<Record<string, string>>(names)) {
          const label = dictionary[key];
          assert.ok(label && search?.includes(normalizeName(label)), key + ' #' + id + ' ' + label);
        }
        const hint = catalog.pointInfo(tier, row, false).hint;
        if (hint.includes(ru['Search the nearby body.'])) bodies++;
        if (id === 312173) assert.ok(hint.includes(ru['Check the nearby backpack.']));
        if (id === 332410) assert.ok(hint.includes(ru['Possible loot']) && hint.includes(names.ru.note_bloody));
        assert.equal(catalog.pointInfo(tier, row, true).hint, '');
      }
    }
  }
  assert.equal(bodies, 13);
});

test('the diary and item guide share the moving carrier without exposing a spoiler on the raw point', () => {
  const tier = 2;
  const rows = entry(catalog.poi, tier);
  const record = rows.find((r) => r[9] === 354765);
  const carrier = rows.find((r) => r[9] === 332410);
  assert.ok(record && carrier);
  assert.equal(entry(catalog.surveys, tier).notes[354765], 'n303');
  assert.deepEqual(catalog.notePoints.get('n303'), [tier, carrier[1], carrier[2], 22, 332410]);
  assert.ok(catalog.itemLocations.get('note_bloody')?.some((p) => p[4] === carrier[9]));
  assert.equal(carrier[10]?.recordTitle, ru['Forge Master’s Diary']);
  assert.ok(catalog.pointInfo(tier, record, false).hint.includes(ru.Cruel));
  for (const row of [record, carrier]) assert.equal(catalog.pointInfo(tier, row, true).hint, '');
});
