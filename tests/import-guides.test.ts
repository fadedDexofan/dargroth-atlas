import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'vitest';
import { guideText, itemMeasures, tierPlacements, writeGuides } from '#tools/import-guides';
import published from '../web/data/v0.4/guides.json' with { type: 'json' };

function definition(kind: string, size: number, weight: number, id = 1) {
  return { kind, size, weight, refs: [['sharedassets2.assets', id, id + 1, id + 2]] };
}

test('item variants retain alternative sizes and exact hundredths without inventing a runtime weight', () => {
  for (const kind of ['Weapon', 'Shield', 'Crossbow', 'Bottle']) {
    assert.deepEqual(itemMeasures([definition(kind, 2, 0), definition(kind, 1, 0, 4)], new Set()), {
      sizes: ['M', 'L'],
      weights: [],
    });
  }
  assert.deepEqual(itemMeasures([definition('Key', -1, 0)], new Set()), { sizes: ['XS'], weights: [0] });
  assert.deepEqual(
    itemMeasures(
      [definition('Grindstone', 0, Math.fround(0.2)), definition('Grindstone', 0, Math.fround(0.15), 4)],
      new Set(),
    ),
    {
      sizes: ['S'],
      weights: [0.15, 0.2],
    },
  );
  assert.throws(() => itemMeasures([definition('Lamp', 0, Math.fround(0.125))], new Set()), /precision/);
});

test('the same component cannot supply two items or be counted as an extra variant', () => {
  const used = new Set<string>();
  itemMeasures([definition('Key', -1, 0)], used);
  assert.throws(() => itemMeasures([definition('Note', 0, 0)], used), /Duplicate/);
  assert.throws(() => itemMeasures([definition('Key', -1, 0), definition('Key', -1, 0, 4)], new Set()), /Duplicate/);
  assert.throws(() => itemMeasures([{ ...definition('Key', 0, 0), refs: [] }], new Set()), /references/);
});

test('each tier checks the actual controller and transform, including unlisted creatures', () => {
  const mapped = new Map([
    [5, 'NissController'],
    [10, 'RatController'],
  ]);
  const niss = [5, 6, 7, 'NissController', 8, 'creature_niss_depth'];
  const rat = [10, 11, 12, 'RatController', 13, null];
  const check = (rows: unknown[]) => tierPlacements(rows, mapped, 'level2', new Set());
  assert.deepEqual(check([rat, niss]), { creature_niss_depth: [5] });
  assert.throws(() => check([niss]), /Missing/);
  assert.throws(() => check([niss, niss]), /Duplicate/);
  assert.throws(() => check([rat, [5, 6, 7, 'SpiderController', 8, 'spider_depth']]), /controller/);
  for (const key of ['creature_skeleton', 'spider_depth', null]) {
    assert.throws(() => check([rat, [...niss.slice(0, 5), key]]), /journal/);
  }
  assert.throws(() => check([niss, [...rat.slice(0, 5), 'creature_niss']]), /journal/);
});

test('the reviewed 0.4.0.3 guide serializes as compact JSON with a single LF', () => {
  assert.equal(guideText(published), JSON.stringify(published) + '\n');
});

test('swapping two spiders of the same family cannot replace a reviewed guide', () => {
  const { creatures } = structuredClone(published);
  const first = creatures[0];
  const second = creatures[1];
  assert.ok(first?.creature_spider_cave && second?.creature_spider_corpse);
  assert.ok(first.creature_spider_corpse && second.creature_spider_cave);
  assert.equal(first.creature_spider_cave.shift(), 187415);
  assert.equal(second.creature_spider_corpse.shift(), 247518);
  first.creature_spider_corpse.unshift(187415);
  second.creature_spider_cave.unshift(247518);
  const dir = mkdtempSync(join(tmpdir(), 'atlas-guides-'));
  try {
    const file = join(dir, 'guides.json');
    const attempt = () => writeGuides(file, { ...published, creatures });
    assert.throws(attempt, /Guide fingerprint/);
    assert.ok(!existsSync(file));
    writeFileSync(file, 'previous');
    assert.throws(attempt, /Guide fingerprint/);
    assert.equal(readFileSync(file, 'utf8'), 'previous');
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('equal sizes and location counts cannot mask swapped axe references', () => {
  const { items, pickups } = structuredClone(published);
  assert.deepEqual(items.Old_Draghian_axe, items.Rusty_Draghian_axe);
  const first = pickups[0];
  const third = pickups[2];
  assert.ok(first?.Old_Draghian_axe && third?.Rusty_Draghian_axe);
  assert.ok(first.Rusty_Draghian_axe && third.Old_Draghian_axe);
  assert.equal(first.Old_Draghian_axe.shift(), 187724);
  assert.equal(third.Rusty_Draghian_axe.shift(), 263328);
  first.Rusty_Draghian_axe.unshift(187724);
  third.Old_Draghian_axe.push(263328);
  assert.throws(() => guideText({ ...published, pickups }), /Guide fingerprint/);
});

test('keep the measured size alongside each scene reference without joining equal IDs across tiers', () => {
  const refs: [string, number, string, string][] = [];
  const variants = [
    { ...definition('Shield', 1, 0), refs: [['level3', 5, 6, 7]] },
    { ...definition('Shield', 2, 0), refs: [['level2', 5, 6, 7]] },
  ];
  itemMeasures(variants, new Set(), (file, id, kind, size) => refs.push([file, id, kind, size]));
  assert.deepEqual(refs, [
    ['level3', 5, 'Shield', 'M'],
    ['level2', 5, 'Shield', 'L'],
  ]);
});

test('a same-key size swap leaves all totals unchanged but fails the reviewed fingerprint', () => {
  const pickupSizes = structuredClone(published.pickupSizes);
  const first = pickupSizes[0];
  assert.ok(first && first.L.includes(219010) && first.M.includes(237414));
  first.L[first.L.indexOf(219010)] = 237414;
  first.M[first.M.indexOf(237414)] = 219010;
  first.L.sort((a, b) => a - b);
  first.M.sort((a, b) => a - b);
  assert.throws(() => guideText({ ...published, pickupSizes }), /Guide fingerprint/);
});
