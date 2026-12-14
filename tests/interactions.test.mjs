import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  indexInteractions,
  interactionHint,
  sceneLayers,
  silhouette,
} from '../web/src/interactions.js';
import { lightPoint, isLiveGroup, liveMask, refreshStack } from '../web/src/map-layers.js';

const data = (name) =>
  JSON.parse(readFileSync(new URL('../web/data/v0.4/' + name + '.json', import.meta.url)));
const scenes = data('interactions');
const { poi } = data('places');
const items = data('interiors');
const lights = data('lights');
const ru = data('ru');
for (const [tier, scene] of scenes.entries()) {
  test('Interaction references resolve within tier ' + (tier + 1), () => {
    const rows = [
      ...poi[tier],
      ...items[tier].items,
      ...scene.points,
      ...lights[tier].map((r) => lightPoint(r, (x) => x)),
    ];
    const { links, anchors, boxes } = indexInteractions(scene, rows);
    const ids = new Set(rows.map((r) => r[9]));
    assert.equal(scene.points.length, [294, 372, 317, 391][tier]);
    for (const [id, kind, to] of scene.links) {
      assert.notEqual(id, to);
      assert.ok(links.get(id).some((l) => l.row[9] === to && l.kind === kind && ru[l.label]));
      assert.ok(links.get(to).some((l) => l.row[9] === id && l.kind === kind && ru[l.label]));
    }

    for (const [key, point] of Object.entries(anchors)) {
      assert.ok(ids.has(+key));
      assert.equal(point.length, 3);
      assert.ok(point.every(Number.isFinite));
    }

    for (const row of rows) {
      if (row[0] === 4 || row[0] === 23) assert.ok(boxes[row[9]]?.length);
      if (row[0] === 23) {
        const calls = links.get(row[9]);
        assert.ok(calls?.length && calls.every((p) => p.kind === 'calls' && p.row[0] === 22));
      }

      if (row[0] >= 21) assert.ok(ru[row[4]], row[4]);
      const hint = interactionHint(row, links.get(row[9]) ?? []);
      if (hint) assert.ok(ru[hint], hint);
    }

    for (const [key, shapes] of Object.entries(boxes)) {
      assert.ok(ids.has(+key));
      for (const shape of shapes) {
        assert.ok(shape.length >= 4);
        for (const xyz of shape) assert.ok(xyz.length === 3 && xyz.every(Number.isFinite));
      }
    }
  });
}

test('Fixture directions distinguish keys, linked switches and return passages', () => {
  const rows = [
    ...poi[0],
    ...items[0].items,
    ...scenes[0].points,
    ...lights[0].map((r) => lightPoint(r, (x) => x)),
  ];
  const { links } = indexInteractions(scenes[0], rows);
  for (const [a, b, forward, back] of [
    [194176, 198278, 'Requires', 'Used at'],
    [211397, 202932, 'Opens', 'Opened by'],
    [181506, 182403, 'Opens together', 'Opens together'],
    [189877, 189881, 'Leads to', 'Leads to'],
  ]) {
    assert.equal(links.get(a).find((t) => t.row[9] === b).label, forward);
    assert.equal(links.get(b).find((t) => t.row[9] === a).label, back);
  }
});

test('Scene layer toggles are independent of Live and keep the planner selection intact', () => {
  const enabled = new Set([0, 4, 19, 23]);
  const hidden = sceneLayers(enabled, false, false, false, false);
  assert.deepEqual([...hidden], [0, 19]);
  assert.deepEqual([...enabled], [0, 4, 19, 23]);
  const all = sceneLayers(enabled, true, true, true, true);
  for (const k of [4, 5, 6, 8, 9, 12, 21, 22, 23]) assert.ok(all.has(k) && !isLiveGroup(k));
  assert.equal(liveMask(all, false), 1);
  const row = scenes[0].points[0];
  assert.equal(refreshStack([row], 0, []).rows[0], row);
});

test('A projected collider excludes internal corners and never spans the camera plane', () => {
  const square = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  const points = [...square, [0.2, 0.2], [1, 1], [0.3, 0]];
  assert.deepEqual(
    silhouette(points, (x, y) => [x, y]),
    square,
  );
  assert.equal(
    silhouette(points, (x, y) => (x === 0 ? null : [x, y])),
    null,
  );
});

test('Changing one category keeps partially selected groups and Live choices', () => {
  const before = new Set([1, 4, 7, 19, 20, 22, 24]);
  const after = sceneLayers(before, undefined, undefined, undefined, true, undefined);
  assert.deepEqual([...after], [...before, 8]);
  const noLoot = sceneLayers(after, undefined, undefined, undefined, undefined, false);
  assert.deepEqual([...noLoot], [1, 4, 19, 20, 22, 24, 8]);
  assert.equal(liveMask(noLoot, false), 7);
  assert.equal(liveMask(noLoot, true), 0);
});

test('Only confirmed rope pairs start attached, with a hint in both directions', () => {
  const { mountedRopes } = data('places');
  const expected = [[], [293492], [316365, 445104], [348241, 513013, 548531]];
  assert.deepEqual(mountedRopes, expected);
  const count = [0, 0, 0, 0];
  for (const [tier, rows] of poi.entries()) {
    const ends = new Set(expected[tier]);
    for (const key of expected[tier]) {
      const pair = scenes[tier].links.filter(([a, kind]) => a === key && kind === 'leads');
      assert.equal(pair.length, 1);
      const other = pair[0][2];
      assert.ok(
        scenes[tier].links.some(([a, kind, b]) => a === other && kind === 'leads' && b === key),
      );
      ends.add(other);
    }

    const links = scenes[tier].links;
    for (const row of rows.filter((r) => r[7] === 'RopeTransition')) {
      const destinations = links
        .filter(([a]) => a === row[9])
        .map(([, kind, to]) => ({ kind, row: rows.find((r) => r[9] === to) }));
      const hint = interactionHint(row, destinations, mountedRopes[tier]);
      assert.ok(ru[hint]);
      assert.equal(hint.includes('already attached'), ends.has(row[9]));
      if (ends.has(row[9])) count[tier]++;
    }
  }

  assert.deepEqual(count, [0, 2, 4, 6]);
});
