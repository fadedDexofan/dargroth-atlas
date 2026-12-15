import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { afterAll, test, vi } from 'vitest';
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
        const destinations = catalog.itemContainers.get(item);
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
  assert.equal([...catalog.itemContainers.values()].flat().length, links);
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
