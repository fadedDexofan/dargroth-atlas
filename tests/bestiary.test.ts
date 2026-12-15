import assert from 'node:assert/strict';
import { test } from 'vitest';
import { creatureLocations, creatureSprite, creatureStats } from '#atlas/bestiary';
import { data, objectData, record, row } from '#tests/geometry-fixture';
import collections from '../web/data/v0.4/collections.json' with { type: 'json' };

test('every journal entry has a shipped sprite and a known vision level', () => {
  const { keys, sprites } = objectData('art');
  assert.ok(record(keys) && Array.isArray(sprites));
  const images = new Set<unknown>();
  for (const [id, , ...stats] of collections.creatures) {
    assert.ok(typeof id === 'string');
    const index = keys[id];
    assert.ok(typeof index === 'number' && sprites[index]);
    images.add(index);
    const details = creatureStats(stats.map(Number), (s) => s);
    assert.equal(details[0][1], String(stats[0]));
    assert.notEqual(details[1][1], '—');
  }
  assert.equal(collections.creatures.length, 18);
  assert.equal(images.size, 8);
});

test('group links cover all original placements exactly once without inventing variants', () => {
  const source = data('interactions');
  assert.ok(Array.isArray(source));
  const tiers = source.map((scene: unknown) => {
    assert.ok(record(scene) && Array.isArray(scene.points) && scene.points.every(row));
    return scene.points;
  });
  const { cards, others } = creatureLocations(tiers);
  const ids = new Set(collections.creatures.map(([id]) => id));
  assert.equal(cards.size, 17);
  for (const key of cards.keys()) assert.ok(ids.has(key), key);
  assert.ok(!cards.has('creature_skeleton'));
  const grouped = new Set([...cards.values(), ...others]);
  assert.equal(grouped.size, 10);
  assert.equal(
    others.reduce((n, g) => n + g.count, 0),
    43,
  );
  assert.equal(
    [...grouped].reduce((n, g) => n + g.count, 0),
    939,
  );
  for (const g of grouped) {
    const rows = tiers.flat().filter((p) => p[0] === 22 && p[4] === g.name);
    assert.equal(g.count, rows.length);
    assert.equal(new Set(rows.map((p) => p[7])).size, 1);
    assert.equal(g.variants, [...cards.values()].filter((value) => value === g).length > 1);
    for (const r of rows) {
      const sprite = creatureSprite(r[7]);
      if (sprite) assert.equal(cards.get(sprite), g);
      else assert.ok(others.includes(g));
    }
  }
  assert.equal(cards.get('spider_Bile_Matriarch'), cards.get('spider_depth'));
  assert.equal(cards.get('spider_depth')?.count, 452);
  assert.equal(creatureLocations([[[24, 0, 0, 0, 'Live', 0, 1, '', 'SpiderController', 12]]]).cards.size, 0);
});
test('zero vision is low, missing data stays unknown and immunity flags are independent', () => {
  const read = (numbers: number[]) => creatureStats(numbers, (s) => s).map(([, value]) => value);
  assert.deepEqual(read([50, 0, 0, 0, 0]), ['50', 'low', 'None listed']);
  assert.deepEqual(read([100, 1, 0, 1, 1]), ['100', 'medium', 'Poison, Bleeding']);
  assert.deepEqual(read([200, 3, 1, 1, 1]), ['200', 'very high', 'Debuffs, Poison, Bleeding']);
  assert.deepEqual(read([]).slice(0, 2), ['—', '—']);
  assert.equal(read([50, 99])[1], '—');
});
