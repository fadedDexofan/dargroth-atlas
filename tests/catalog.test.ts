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
