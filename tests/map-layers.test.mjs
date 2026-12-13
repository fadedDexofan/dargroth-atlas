import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  lightPoint,
  lootPoints,
  liveMask,
  refreshStack,
  layerOrder,
  layerGroups,
} from '../docs/src/map-layers.js';
import { lootSource } from '../docs/src/live-loot.js';

const tr = (value) => value;
const catalog = new Map([['bandage', { name: 'Bandage', search: 'bandage verband' }]]);
const chest = [7, 5, 10, 2, 'Chest', 0, 1, 'BoxAction', 'Chest', 11380];
const state = { id: 2, tier: 1, lootRev: 100 };
const frame = {
  id: 2,
  tier: 1,
  rev: 100,
  items: [[11, -5, 2, 10, 'bandage']],
  containers: [
    [11, -5, 2, 10, false, ['bandage', 'bandage']],
    [-1, -4, 1, 10, true, []],
    [23, 1, 0, 9, null, null],
  ],
};

test('light groups preserve initial state, activation and switch location', () => {
  const lit = lightPoint([3, 6, 2, 77, 'Lamp', 'lit', 'switch', [2, 5, 1, 38]], tr);
  assert.deepEqual(lit.slice(0, 5), [16, 3, 6, 2, 'Lamp']);
  assert.match(lit[10].hint, /X 2 .*Z 5 .*Y 1/);
  assert.match(lit[10].flag, /Lit/);
  for (const action of ['use', 'rest', 'statues', 'pedestals', 'switch']) {
    const point = lightPoint([1, 1, 1, 1, 'Lamp', 'off', action, null], tr);
    assert.equal(point[0], 17);
    assert.ok(point[10].hint);
  }

  const unknown = lightPoint([1, 1, 1, 2, 'Lamp', 'unknown', 'unknown', null], tr);
  assert.equal(unknown[0], 18);
  assert.match(unknown[10].flag, /unknown/);
});

test('complete local light catalog is searchable and does not collide with static IDs', () => {
  const tiers = JSON.parse(readFileSync('docs/data/v0.4/lights.json', 'utf8'));
  assert.equal(tiers.length, 4);
  for (const tier of tiers) {
    const rows = tier.map((r) => lightPoint(r, tr));
    assert.ok(rows.length > 0);
    assert.equal(new Set(rows.map((row) => row[9])).size, tier.length);
    for (const row of rows) {
      assert.ok(row.slice(1, 4).every(Number.isFinite));
      assert.equal(typeof row[9], 'string');
      assert.ok(row[10].flag);
    }
  }
});

test('live loot projects coordinates, preserves duplicates, and distinguishes empty from unknown', () => {
  const [item, matched, empty, unknown] = lootPoints(frame, [-10, 20], [chest], catalog, tr, 3);
  assert.deepEqual(item.slice(0, 5), [19, 5, 10, 2, 'Bandage']);
  assert.equal(matched[10].containerId, 11380);
  assert.notEqual(matched[9], item[9]);
  assert.match(matched[10].hint, /Bandage ×2/);
  assert.match(matched[10].search, /verband/);
  assert.match(empty[10].hint, /Empty/);
  assert.match(unknown[10].hint, /unknown/);
  assert.equal(
    lootPoints(frame, [-10, 20], [chest, chest], catalog, tr, 2)[0][10].containerId,
    undefined,
  );
  assert.equal(lootPoints(frame, [-10, 20], [chest], catalog, tr, 1).length, 1);
  assert.equal(liveMask(new Set([19, 20]), true), 0);
  assert.equal(liveMask(new Set([20]), false), 2);
});

test('loot polling is opt-in, revision-bound and rejects stale responses even after a hero swap', async () => {
  const requests = [];
  const results = [];
  const poll = lootSource(
    () => new Promise((resolve) => requests.push(resolve)),
    (frame) => results.push(frame),
  );
  await poll(state, 0);
  await poll(null, 3);
  assert.equal(requests.length, 0);
  const first = poll(state, 3);
  const second = poll({ ...state, id: 3 }, 3);
  requests[1]({ ...frame, id: 3 });
  await second;
  requests[0](frame);
  await first;
  assert.equal(results.at(-1).id, 3);
  await poll({ ...state, id: 3 }, 3);
  assert.equal(requests.length, 2);
  await poll(state, 0);
  assert.equal(results.at(-1), null);
});

test('wrong tier, revision, malformed payloads, and disconnections never preserve loot', async () => {
  for (const invalid of [
    { ...frame, tier: 2 },
    { ...frame, rev: 50 },
    { ...frame, items: [[1, 'x', 2, 3, 'item']] },
    null,
  ]) {
    const seen = [];
    const poll = lootSource(
      async () => invalid,
      (r) => seen.push(r),
    );
    await poll(state, 3);
    assert.ok(seen.every((r) => r === null));
  }

  const seen = [];
  const poll = lootSource(
    async () => frame,
    (r) => seen.push(r),
  );
  await poll(state, 3);
  assert.equal(seen.at(-1), frame);
  await poll(null, 3);
  assert.equal(seen.at(-1), null);
});

test('a revision preserves selected identity and removes all stale grouped rows', () => {
  const [item, box] = lootPoints(frame, [-10, 20], [chest], catalog, tr, 3);
  const next = lootPoints(
    { ...frame, containers: [[11, -5, 2, 10, true, []]] },
    [-10, 20],
    [chest],
    catalog,
    tr,
    2,
  );
  const hits = [item, box, chest];
  assert.equal(refreshStack(hits, 0, next), null);
  assert.deepEqual(refreshStack(hits, 1, next), { rows: [next[0], chest], index: 0 });
  assert.equal(refreshStack(hits, 1, next).rows[0][10].hint, 'Empty');
  assert.deepEqual(refreshStack(hits, 2, []), { rows: [chest], index: 0 });
  assert.equal(refreshStack(hits, 1, []), null);
});

test('layer controls cover every group and each light action has a translation', () => {
  const dictionary = JSON.parse(readFileSync('docs/data/v0.4/ru.json', 'utf8'));
  const data = JSON.parse(readFileSync('docs/data/v0.4/lights.json', 'utf8')).flat();
  const localize = (text) => {
    assert.ok(dictionary[text]?.trim(), text);

    return dictionary[text];
  };

  assert.deepEqual(
    [...layerOrder].sort((a, b) => a - b),
    Array.from({ length: 16 + layerGroups.length }, (_, i) => i),
  );
  for (const [label] of layerGroups) localize(label);
  for (const row of data) {
    const point = lightPoint(row, localize);
    if (point[0] === 17) assert.ok(point[10].hint);
  }
});

test('container matching includes exactly two centimetres across signs and all three axes', () => {
  for (const sign of [-1, 1]) {
    for (const axis of [1, 2, 3]) {
      const shifted = [...chest];
      shifted[axis] += sign * 0.02;
      assert.equal(lootPoints(frame, [-10, 20], [shifted], catalog, tr, 2)[0][10].containerId, 11380);
      shifted[axis] += sign * 0.01;
      assert.equal(
        lootPoints(frame, [-10, 20], [shifted], catalog, tr, 2)[0][10].containerId,
        undefined,
      );
    }
  }
});

test('all scene containers map back to their own IDs after a world-space round trip', () => {
  const { poi, origins } = JSON.parse(readFileSync('docs/data/v0.4/places.json', 'utf8'));
  for (const [tier, scene] of poi.entries()) {
    const [ox, oz] = origins[tier];
    const fixtures = scene.filter((row) => row[0] === 7);
    assert.ok(fixtures.length);
    const containers = fixtures.map(([, x, z, y], i) => [i, x + ox, y, oz - z, false, null]);
    const projected = lootPoints({ containers }, origins[tier], scene, catalog, tr, 2);
    assert.deepEqual(
      projected.map((row) => row[10].containerId),
      fixtures.map((row) => row[9]),
    );
  }
});

test('Observed creatures have separate identities and never imply a spawn or a drop', () => {
  const data = {
    ...frame,
    creatures: [
      [11, -5, 2, 10, 'SpiderController'],
      [14, -6, 3, 12, 'UnknownController'],
    ],
  };
  const scene = [[22, 5, 10, 2, 'Spider', 1, 1, 'SpiderController', 'Spider', 555]];
  const rows = lootPoints(data, [-10, 20], scene, catalog, tr, 4);
  assert.equal(liveMask(new Set([24]), false), 4);
  assert.equal(liveMask(new Set([24, 20, 19]), true), 0);
  assert.deepEqual(rows[0].slice(0, 5), [24, 5, 10, 2, 'Spider']);
  assert.equal(rows[0][9], 'creature-11');
  assert.equal(rows[1][4], 'Creature');
  assert.equal(refreshStack(rows, 0, []), null);
  assert.equal(lootPoints(data, [-10, 20], scene, catalog, tr, 3).length, 4);
});

test('Missing or malformed observations never leave a stale creature on the map', async () => {
  let next = { ...frame, creatures: [[23, 1, 2, 3, 'RatController']] };
  let shown;
  const poll = lootSource(
    async () => next,
    (data) => {
      shown = data;
    },
  );
  await poll(state, 4);
  assert.equal(shown, next);
  next = { ...frame, rev: 101, creatures: [[23, 1, NaN, 3, 'RatController']] };
  await poll({ ...state, lootRev: 101 }, 4);
  assert.equal(shown, null);
});
