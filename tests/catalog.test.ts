import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { creatureLocations } from '#atlas/bestiary';
import { lootPoints } from '#atlas/map-layers';
import { pointKeys } from '#atlas/art';
import { readFile } from 'node:fs/promises';
import { afterAll, test, vi } from 'vitest';
import type { Destination } from '#atlas/catalog';
import { entry } from '#atlas/entry';
import { itemGuide } from '#atlas/item-guide';
import { markerFlag } from '#atlas/map-layers';
import guides from '../web/data/v0.4/guides.json' with { type: 'json' };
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

test('withheld spawn records cannot open a map card or become a selectable layer', () => {
  assert.equal(catalog.groupAvailable(9, false), false);
  for (const [tier, id] of [244817, 323033, 281865, 364373].entries()) {
    assert.equal(
      entry(catalog.poi, tier).some((row) => row[9] === id),
      false,
    );
    assert.equal(
      entry(catalog.poi, tier).some((row) => row[0] === 9 || row[7] === 'CreatureSpawnPoint'),
      false,
    );
  }
  assert.equal(catalog.groupAvailable(22, false), true);
  assert.equal(catalog.groupAvailable(23, false), true);
});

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
  assert.deepEqual(catalog.possibleContainers, new Set([324474]));
  let links = 0;
  for (const [tier, lists] of prefills.entries()) {
    for (const [key, keys] of Object.entries(lists)) {
      const id = Number(key);
      const match = entry(points, tier).find((row) => row[0] === 7 && row[9] === id);
      const marker = entry(catalog.poi, tier).find((row) => row[0] === 7 && row[9] === id);
      assert.ok(match && marker, key);
      const stock = catalog.pointInfo(tier, marker, false).stock;
      assert.ok(stock, key);
      const conditional = tier === 1 && id === 324474;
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
  assert.equal(all.filter((point) => point[3] === 7).length, links + 18);
  assert.equal(all.filter((p) => p[3] === 11 || p[3] === 22).length, 33);
  assert.equal(all.filter((p) => p[3] === 21).length, 9);
  assert.equal(all.length, links + 33 + 699 + 18 + 9);
});

test('each pouch leads to its own container, without promising coins or a fixed inventory', () => {
  const markers = catalog.poi.map((scene) => scene.filter((row) => row[8] === 'BagOfCoins'));
  assert.deepEqual(
    markers.map((rows) => rows.length),
    [17, 1, 0, 0],
  );
  // Independent extract of the active containers with a matching 3D pouch model.
  const transforms = markers.map((rows) => rows.map(([, x, z, y, , , , , , id]) => [id, x, z, y]));
  assert.equal(
    createHash('sha256').update(JSON.stringify(transforms)).digest('hex'),
    '408daf6f230c1a03e3614096cfe246ab453c777dd3f06eb65656fa2a3a093054',
  );
  assert.deepEqual(
    catalog.itemLocations.get('BagOfCoins'),
    markers.flatMap((rows, tier) => rows.map((r) => [tier, r[1], r[2], 7, r[9]])),
  );
  assert.equal(catalog.itemDimensions.has('BagOfCoins'), false);
  for (const [tier, rows] of markers.entries())
    for (const marker of rows) {
      assert.deepEqual(marker.slice(4, 8), [names.ru.BagOfCoins, 1, 1, 'Container']);
      assert.ok(marker[10]?.search?.includes(names.en.BagOfCoins.toLowerCase()));
      assert.deepEqual(pointKeys(marker), ['BagOfCoins']);
      assert.equal(
        catalog.itemLocations.get('item_coin')?.some((p) => p[0] === tier && p[4] === marker[9]),
        false,
      );
      assert.deepEqual(catalog.pointInfo(tier, marker, false), {
        flag: ru['Possible location'],
        hint: ru['Empty pouches can disappear.'],
      });
      assert.equal(catalog.pointInfo(tier, marker, true).hint, '');
      assert.equal(catalog.pointInfo(tier, marker, true).stock, undefined);
    }
});

test('pouches show only the inventory observed by Live, until it disconnects', () => {
  const [ox, oz] = entry(catalog.origins, 1);
  const row = entry(catalog.poi, 1).find((p) => p[0] === 7 && p[9] === 337517);
  assert.ok(row);
  try {
    for (const keys of [['item_coin', 'item_coin'], [], null]) {
      catalog.replaceLoot(
        { id: 3, tier: 2, rev: 1, items: [], containers: [[197, ox + 36.59, -0.07, oz - 56.28, true, keys]] },
        2,
      );
      assert.deepEqual(catalog.pointInfo(1, row, false).stock, catalog.contents({ keys, hint: '' }, true));
      assert.equal(catalog.pointInfo(1, row, true).stock, undefined);
      assert.equal(catalog.pointInfo(1, row, false).hint, '');
    }
  } finally {
    catalog.replaceLoot(null, 0);
  }
  assert.equal(catalog.pointInfo(1, row, false).stock, undefined);
  assert.equal(catalog.pointInfo(1, row, false).hint, ru['Empty pouches can disappear.']);
});

test('the nine relocatable handles lead to taps without claiming a fixed loot location', () => {
  const pairs = [
    [1, 247129, 246273],
    [2, 285360, 283776],
    [2, 325952, 324813],
    [2, 392448, 287607],
    [3, 331123, 329725],
    [3, 361146, 450348],
    [4, 407337, 530338],
    [4, 468824, 311085],
    [4, 525477, 523221],
  ] as const;
  const sources = catalog.itemLocations.get('water');
  assert.equal(sources?.length, pairs.length);
  for (const [tier, id, handle] of pairs) {
    const rows = entry(catalog.poi, tier - 1);
    assert.ok(!rows.some((row) => row[9] === handle), String(handle));
    const raw = entry(catalog.interiors, tier - 1).items.find((row) => row[9] === handle);
    const tap = rows.find((row) => row[9] === id);
    assert.ok(raw && tap);
    assert.equal(tap[0], 21);
    assert.equal(tap[7], 'ReservoirTapAction');
    assert.equal(tap[10]?.aliasId, handle);
    assert.deepEqual(
      sources.filter(([n, , , , key]) => n === tier - 1 && key === id),
      [[tier - 1, tap[1], tap[2], 21, id]],
    );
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
    key_bronze: [[183639, 213224], [], [280004, 476162]],
    key_gold: [[337590], [], [275391, 476160]],
    key_mechanics: [[340961], [256536], [263760]],
    key_metal: [[340956], [260348], [266870, 266871, 462574]],
    key_usual: [[], [245082], [254891]],
    note_diary_page: [[191346, 191347, 191348]],
    note_bloody: [
      [235331, 273725, 275958, 320914],
      [252420, 466325],
      [332421, 354775, 475286],
    ],
    note_usual: [
      [249609, 288000, 299652, 302037, 328895],
      [312189],
      [394989, 429150],
      [313648, 435259, 471135, 473905],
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
        assert.equal(group, id === 332421 ? 22 : 11);
        assert.equal(row[7], id === 332421 ? 'CruelController' : key.startsWith('key_') ? 'Key' : 'Note');
        if (row[7] === 'Key') assert.equal(row[4], labels[key]);
        if (row[7] === 'Note') {
          const note = entry(catalog.surveys, tier).notes[id];
          const title = catalog.archiveRows.find(([entryId]) => entryId === note)?.[1];
          assert.ok(title && row[4].includes(title), row[4]);
        }
        if (group === 22) {
          assert.equal(row[4], ru.Krael);
          assert.equal(row[10]?.family, ru.Cruel);
        }
        assert.equal(catalog.groupAvailable(group, true), false);
        const search = row[10]?.search;
        assert.ok(search?.includes(key), key + ' #' + id);
        for (const dictionary of Object.values<Record<string, string>>(names)) {
          const label = dictionary[key];
          assert.ok(label && search?.includes(normalizeName(label)), key + ' #' + id + ' ' + label);
        }
        const hint = catalog.pointInfo(tier, row, false).hint;
        if (hint.includes(ru['Search the nearby body.'])) bodies++;
        if (id === 312189) assert.ok(hint.includes(ru['Check the nearby backpack.']));
        if (id === 332421) assert.ok(hint.includes(ru['Possible loot']) && hint.includes(names.ru.note_bloody));
        assert.equal(catalog.pointInfo(tier, row, true).hint, '');
      }
    }
  }
  assert.equal(bodies, 13);
});

test('the diary and item guide share the moving carrier without exposing a spoiler on the raw point', () => {
  const tier = 2;
  const rows = entry(catalog.poi, tier);
  const record = rows.find((r) => r[9] === 354776);
  const carrier = rows.find((r) => r[9] === 332421);
  assert.ok(record && carrier);
  assert.equal(entry(catalog.surveys, tier).notes[354776], 'n303');
  assert.deepEqual(catalog.notePoints.get('n303'), [tier, carrier[1], carrier[2], 22, 332421]);
  assert.ok(catalog.itemLocations.get('note_bloody')?.some((p) => p[4] === carrier[9]));
  assert.equal(carrier[10]?.recordTitle, ru['Forge Master’s Diary']);
  assert.ok(catalog.pointInfo(tier, record, false).hint.includes(ru.Krael));
  for (const row of [record, carrier]) assert.equal(catalog.pointInfo(tier, row, true).hint, '');
});

test('every static encounter matches its own journal key and preserves its family for Live', () => {
  const groups = creatureLocations(catalog.poi);
  assert.equal(groups.cards.size, 17);
  assert.equal(groups.cards.has('creature_skeleton'), false);
  assert.equal(groups.cards.get('spider_Bile_Matriarch')?.count, 11);
  assert.equal(groups.cards.get('creature_niss')?.count, 68);
  const references = catalog.poi.flatMap((rows, tier) =>
    rows
      .filter((row) => row[0] === 22)
      .sort((a, b) => Number(a[9]) - Number(b[9]))
      .map((row) => {
        const key = row[10]?.creature;
        if (key) {
          assert.equal(groups.cards.get(key)?.name, row[4]);
          assert.deepEqual(pointKeys(row), [key]);
        } else assert.ok(row[7] === 'PrisonerController' || row[7] === 'RatController');
        return [tier, row[9], row[7], key ?? null];
      }),
  );
  assert.equal(references.length, 939);
  // SHA-256 of (tier, transform, controller, CharacterName) in the private 0.4.0.2 export.
  assert.equal(
    createHash('sha256').update(JSON.stringify(references)).digest('hex'),
    '1d13f26b0b6799ef83d298a2fee03e30b4ee7a0f322b84417992eaffd5fc36a8',
  );
  const actors = lootPoints(
    { items: [], containers: [], creatures: [[17, 0, 0, 0, 'SpiderController']] },
    [0, 0],
    entry(catalog.poi, 0),
    new Map(),
    (v) => v,
    4,
  );
  assert.equal(actors[0]?.[4], ru.Spider);
});

test('pickup size follows the exact tier and scene ID without changing the possibility flag', () => {
  const counts: number[] = [];
  for (const [tier, points] of catalog.poi.entries()) {
    const variants = new Map<number, string>();
    for (const [size, ids] of Object.entries(entry(guides.pickupSizes, tier))) {
      for (const id of ids) variants.set(id, ru.Size + ' ' + size);
    }
    counts.push(variants.size);
    for (const row of points) {
      const id = row[9];
      const possible = ru['Possible location'];
      const size = row[0] === 15 && typeof id === 'number' ? variants.get(id) : undefined;
      assert.equal(row[10]?.sizeLabel, size);
      assert.equal(markerFlag(row, possible, false), size ? possible + ' · ' + size : possible);
      assert.equal(markerFlag(row, possible, true), possible);
      if (size && typeof id === 'number') variants.delete(id);
    }
    assert.equal(variants.size, 0);
  }
  assert.deepEqual(counts, [29, 14, 46, 14]);
});

test('ground items retain their exact source, translated title and uncertain status', () => {
  const references: [number, number, string][] = [];
  const stuck: [number, number][] = [];
  assert.equal(catalog.itemLocations.size, 108);
  assert.equal([...catalog.itemLocations.values()].flat().length, 851);
  for (const [key, destinations] of catalog.itemLocations) {
    for (const [tier, u, v, group, id] of destinations) {
      if (group !== 15) continue;
      assert.ok(typeof id === 'number');
      const row = entry(catalog.poi, tier).find((p) => p[0] === group && p[9] === id);
      assert.ok(row);
      assert.deepEqual(row.slice(1, 3), [u, v]);
      assert.equal(row[4], labels[key]);
      assert.equal(row[5], 0); // The zoom layer needs the original flag.
      assert.equal(catalog.pointInfo(tier, row, false).flag, ru['Possible location']);
      assert.deepEqual(pointKeys(row), [key]);
      assert.ok(row[10]?.search?.includes(normalizeName(key)));
      const hint = catalog.pointInfo(tier, row, false).hint;
      assert.ok(hint);
      if (hint.includes(ru.Strength)) stuck.push([tier, id]);
      assert.equal(catalog.pointInfo(tier, row, true).hint, '');
      references.push([tier, id, key]);
    }
  }
  assert.deepEqual(
    stuck.sort(([tierA, idA], [tierB, idB]) => tierA - tierB || idA - idB),
    [
      [0, 184129],
      [0, 187724],
      [0, 213014],
      [1, 247969],
    ],
  );
  assert.equal(references.length, 699);
  assert.equal(new Set(references.map((r) => r[2])).size, 83);
  assert.ok(!references.some(([t, id]) => (t === 0 && id === 192129) || (t === 2 && id === 275624)));
  references.sort(([a, i], [b, j]) => a - b || i - j);
  assert.equal(
    createHash('sha256').update(JSON.stringify(references)).digest('hex'),
    'ce7edfb0c9ba815f4aef7f51bb2f21f6e240502dde613b87850a1248e702707a',
  );
});
