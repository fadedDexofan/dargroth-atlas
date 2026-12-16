import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'vitest';
import { readGuides } from '#atlas/guide-data';
import source from '../web/data/v0.4/guides.json' with { type: 'json' };

test('guide indexes distinguish scene IDs, state-dependent weights and genuine zeroes', () => {
  const { items, creatures, pickups } = readGuides(source);
  assert.equal(items.size, 171);
  assert.equal(
    creatures.reduce((n, t) => n + t.size, 0),
    896,
  );
  assert.deepEqual(
    pickups.map((t) => t.size),
    [193, 134, 210, 162],
  );
  assert.deepEqual(items.get('key_bronze'), { sizes: ['XS'], weights: [0] });
  assert.deepEqual(items.get('ancient_sword'), { sizes: ['M', 'L'], weights: [] });
  assert.deepEqual(items.get('grindstone_usual'), { sizes: ['S'], weights: [0.15, 0.2] });
  const { creatures: indices } = readGuides({ ...source, creatures: [{ a: [5] }, { b: [5] }, {}, {}] });
  assert.deepEqual(
    indices.map((t) => t.get(5)),
    ['a', 'b', undefined, undefined],
  );
});

test('sizes and fixed weights match the original definitions for every item ID', () => {
  // Derived independently from the 0.4.0.2 report. Swapping two items can
  // leave the counts and every location unchanged.
  const rows = [...readGuides(source).items]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, { sizes, weights }]) => [key, sizes, weights]);
  assert.equal(
    createHash('sha256').update(JSON.stringify(rows)).digest('hex'),
    '1f88be810f1847f94acf2a713d552e77c572489409b878e30c58a848a7603230',
  );
});

test('reject weights that would round to zero or a different amount in the guide', () => {
  for (const weight of [0.004, 0.125, Math.fround(0.3)]) {
    const items = { ...source.items, rope_usual: { sizes: ['M'], weights: [weight] } };
    assert.throws(() => readGuides({ ...source, items }), /dimensions for rope_usual/);
  }
});

test('reject ambiguous and incomplete guide links instead of guessing a name or weight', () => {
  const items = { sizes: ['XS'], weights: [] };
  for (const invalid of [null, NaN, [], {}, { items: null }]) assert.throws(() => readGuides(invalid));
  for (const value of [
    null,
    'L',
    {},
    { sizes: [], weights: [1] },
    { sizes: ['S', 'S'], weights: [] },
    { sizes: ['L', 'M'], weights: [1] },
    { sizes: ['invalid'], weights: [] },
    { sizes: ['S'] },
    ...[[-1], [null], [0, 0], [2, 1], [Infinity], ['0']].map((weights) => ({ ...items, weights })),
  ])
    assert.throws(() => readGuides({ ...source, items: { item: value } }), /dimensions/);
  for (const creatures of [
    null,
    [],
    [null, {}, {}, {}],
    ...[{ a: [4], b: [4] }, { a: 1 }, { a: [] }, { a: [0] }, { a: [-1] }, { a: ['1'] }, { a: [1.2] }, { '': [1] }].map(
      (t) => [t, {}, {}, {}],
    ),
  ])
    assert.throws(() => readGuides({ ...source, creatures }));
  assert.throws(() => readGuides({ ...source, pickups: [{}, {}, { ghost: [7] }, {}] }), /Unverified/);
});

test('a partial guide must not silently drop item sizes or loose items', () => {
  // Missing definitions for items without a loose placement would otherwise
  // evade the per-point check. Removing one point leaves valid IDs as well.
  const items = Object.fromEntries(Object.entries(source.items).filter(([id]) => id !== 'picklock'));
  assert.throws(() => readGuides({ ...source, items }), /Incomplete item/);
  assert.throws(() => readGuides({ ...source, items: {}, pickups: [{}, {}, {}, {}] }), /Incomplete item/);
  for (const [i] of source.pickups.entries()) {
    const pickups = structuredClone(source.pickups);
    pickups[i]?.book_ancient.pop();
    assert.throws(() => readGuides({ ...source, pickups }), /Incomplete pickup/);
  }
});

test('loose sizes distinguish the same item on one tier and across tiers, independent of row order', () => {
  const pickupSizes = structuredClone(source.pickupSizes);
  for (const tier of pickupSizes) for (const ids of Object.values(tier)) ids.reverse();
  const guide = readGuides({ ...source, pickupSizes });
  const sizes = guide.pickupSizes;
  assert.deepEqual(
    sizes.map((tier) => tier.size),
    [29, 14, 46, 14],
  );
  assert.equal(sizes[0]?.get(219010), 'L');
  assert.equal(sizes[0]?.get(237414), 'M');
  assert.equal(sizes[0]?.get(310919), 'L');
  assert.equal(sizes[1]?.get(263888), 'M');
  assert.equal(sizes[0]?.has(189985), false);
  // Derived from level/transform refs in the original report, sorted by tier and transform.
  const rows = sizes.flatMap((tier, i) =>
    [...tier].sort(([a], [b]) => a - b).map(([id, size]) => [i + 1, id, guide.pickups[i]?.get(id), size]),
  );
  assert.equal(
    createHash('sha256').update(JSON.stringify(rows)).digest('hex'),
    '1e9e81fb8023e3524eb00905043e6c2ccc7fa4ce1d3afce9cd32cceef916e71a',
  );
});

test('reject missing, duplicate, impossible or unrelated size links', () => {
  const [first, ...rest] = source.pickupSizes;
  assert.ok(first && first.L.includes(219010));
  const omitted = first.L.filter((id) => id !== 219010);
  for (const tier of [
    { ...first, L: omitted },
    { ...first, M: [...first.M, 219010] },
    { ...first, L: omitted, XS: [219010] },
    { ...first, M: [...first.M, 189985] },
    { ...first, L: [...first.L, 263888] },
  ])
    assert.throws(() => readGuides({ ...source, pickupSizes: [tier, ...rest] }), /size|ambiguous/);
});
