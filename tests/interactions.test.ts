import { test } from 'vitest';
import assert from 'node:assert/strict';
import { entry } from '#atlas/entry';
import { navigation } from '#atlas/walk';
import { terrain } from '#atlas/surface';
import { data, geometry, objectData, places, interiors, survey, numbers, record, row } from '#tests/geometry-fixture';
import type { Interactions, Vec } from '#atlas/interactions';
import type { Light, Row } from '#atlas/map-layers';
import {
  walkTarget,
  indexInteractions,
  interactionHint,
  pouchPoints,
  sceneLayers,
  silhouette,
} from '#atlas/interactions';
import { lightPoint, isLiveGroup, liveMask, refreshStack } from '#atlas/map-layers';

function list<T>(value: unknown, valid: (item: unknown) => item is T): value is T[] {
  return Array.isArray(value) && value.every(valid);
}

function vector(value: unknown): value is Vec {
  return numbers(value) && value.length === 3;
}

function id(value: unknown) {
  return typeof value === 'string' || Number.isInteger(value);
}

const relations: Interactions['links'][number][1][] = [
  'opens',
  'unlocks',
  'moves',
  'activates',
  'requires',
  'disarms',
  'triggers',
  'paired',
  'calls',
  'hatch',
  'leads',
  'shelter',
];
function link(value: unknown): value is Interactions['links'][number] {
  return Array.isArray(value) && value.length === 3 && id(value[0]) && relations.includes(value[1]) && id(value[2]);
}

function sceneData(value: unknown): value is Interactions & { points: Row[] } {
  return (
    record(value) &&
    list(value.points, row) &&
    list(value.links, link) &&
    numbers(value.unsafeRest) &&
    record(value.arrivals) &&
    Object.values(value.arrivals).every(vector) &&
    record(value.anchors) &&
    Object.values(value.anchors).every(vector) &&
    record(value.boxes) &&
    Object.values(value.boxes).every(
      (shapes) => Array.isArray(shapes) && shapes.every((shape: unknown) => list(shape, vector)),
    )
  );
}

const activation: Light[6][] = [
  'use',
  'rest',
  'statues',
  'pedestals',
  'switch',
  'obelisk',
  'artifact',
  'portal',
  'core',
  'statue',
  'unknown',
];
function light(value: unknown): value is Light {
  return (
    Array.isArray(value) &&
    value.length === 8 &&
    value.slice(0, 4).every(Number.isFinite) &&
    typeof value[4] === 'string' &&
    ['lit', 'off', 'unknown'].includes(value[5]) &&
    activation.includes(value[6]) &&
    (value[7] === null || numbers(value[7]))
  );
}

test('pouches reject malformed data and duplicate IDs without changing the tier', () => {
  const tier: Row[] = [[7, 1, 2, 3, 'Safe', 0, 1, 'Container', 'Safe', 23]];
  const label = { name: 'Pouch', search: 'pouch' };
  const valid = [22, 12, 23, -1];
  for (const raw of [
    null,
    {},
    [null],
    [[22, 1, 2]],
    [[22, 1, 2, 3, 4]],
    [[0, 1, 2, 3]],
    [[23, 1, 2, 3]],
    [valid, valid],
    [[22.1, 1, 2, 3]],
    [['22', 1, 2, 3]],
    [[22, null, 2, 3]],
    [[22, 1, '2', 3]],
    [[22, 1, 2, undefined]],
    [[22, Number.NaN, 2, 3]],
    [[22, 1, Infinity, 3]],
    [[22, 1, 2, -Infinity]],
  ])
    assert.throws(() => pouchPoints(raw, tier, label), /pouch/);
  assert.deepEqual(pouchPoints([], tier, label), []);
  assert.deepEqual(pouchPoints([valid], tier, label), [
    [7, 12, 23, -1, 'Pouch', 1, 1, 'Container', 'BagOfCoins', 22, { item: 'BagOfCoins', hint: '', search: 'pouch' }],
  ]);
  assert.equal(tier.length, 1);
});

test('Walk rejects a missing, detached or malformed landing before moving the camera', () => {
  const rows: Row[] = [[6, 10, 20, 3, '', 0, 1, 'RopeTransition', '', 17]];
  const index = (arrivals: Interactions['arrivals']) =>
    indexInteractions({ arrivals, unsafeRest: [], anchors: {}, boxes: {}, links: [] }, rows);
  assert.throws(() => index({}), /landing/);
  assert.throws(() => index({ 17: [1, 2, Infinity] }), /landing/);
  assert.throws(() => index({ 17: [1, 2, 3], 18: [2, 3, 4] }), /landing/);
  const pin = { x: 10, y: 3, z: 20 };
  assert.deepEqual(walkTarget(pin, rows[0], index({ 17: [1, 2, 3] })), { x: 1, y: 3, z: 2 });
});

const scenes = data('interactions');
const { poi, mountedRopes } = places();
const items = interiors();
const lights = data('lights');
const ru = objectData('ru');
assert.ok(list(scenes, sceneData) && scenes.length === 4);
assert.ok(list(lights, (tier): tier is Light[] => list(tier, light)) && lights.length === 4);
// Surveyed support every 29 cm from the actual SpawnPoint. The first two
// routes cross a stone deck. The rope descends from a small mound onto tile.
test.each([
  [2, 250788, 202.5, [0, -0.05, -0.05, -0.05, -0.05]],
  [2, 250790, 292.5, [0, 0, 0, 0, 0]],
  [4, 510722, 270, [0.072, 0.055, 0.015, 0, 0]],
] as const)('tier %i passage %i follows the floor away from the rock', (tier, id, angle, floor) => {
  const target = entry(scenes, tier - 1).arrivals?.[id];
  assert.ok(target);
  const [x, z, y] = target;
  const g = geometry(tier);
  const nav = navigation(terrain(g.data, g.terrainMask, survey(tier)));
  const landing = nav.snap(x, z, y);
  assert.ok(landing);
  const yaw = (angle * Math.PI) / 180;
  const dx = (Math.sin(yaw) * 2.9) / 60;
  const dz = (-Math.cos(yaw) * 2.9) / 60;
  let p = landing;
  for (let i = 0; i <= 24; i++) {
    if (i > 0) p = nav.advance(p, dx, dz);
    assert.ok(Math.hypot(p[0] - x - i * dx, p[2] - z - i * dz) < 0.01);
    if (i % 6 === 0) assert.ok(Math.abs(p[1] - entry(floor, i / 6)) < 0.12, 'foot height at step ' + i);
  }
});

for (const [tier, scene] of scenes.entries()) {
  test('Walk uses the local landing of each active passage on tier ' + (tier + 1), () => {
    const markers = [...entry(poi, tier), ...scene.points];
    const index = indexInteractions(scene, [
      ...markers,
      ...entry(items, tier).items,
      ...entry(lights, tier).map((r) => lightPoint(r, (x) => x)),
    ]);
    const g = geometry(tier + 1);
    const nav = navigation(terrain(g.data, g.terrainMask, survey(tier + 1)));
    assert.ok(index.arrivals);
    assert.equal(Object.keys(index.arrivals).length, [10, 17, 29, 24][tier]);
    for (const row of markers) {
      const [, x, z, y, , , active, kind, , id] = row;
      const marker = { x, y, z };
      const at = walkTarget(marker, row, index);
      if (!active || !['LadderTransition', 'RopeTransition', 'GrillTransition'].includes(kind)) {
        assert.equal(at, marker);
        continue;
      }
      assert.deepEqual([at.x, at.z, at.y], index.arrivals[id]);
      assert.deepEqual(marker, { x, y, z });
      assert.equal(walkTarget(marker, undefined, index), marker);
      const floor = nav.snap(at.x, at.z, at.y);
      assert.ok(floor);
      assert.ok(Math.hypot(floor[0] - at.x, floor[1] - at.y, floor[2] - at.z) < 0.61);
      if (tier === 0 && id === 204583) assert.deepEqual([at.x, at.z, at.y], [53.11, 212.7, 0.02]);
      if (tier === 3 && id === 308594) assert.deepEqual([at.x, at.z, at.y], [150.38, 313.52, 0.05]);
      if (tier === 3 && id === 512582) assert.deepEqual([at.x, at.z, at.y], [143.44, 197.48, 0.05]);
    }
  });

  test('Interaction references resolve within tier ' + (tier + 1), () => {
    const rows = [
      ...entry(poi, tier),
      ...entry(items, tier).items,
      ...scene.points,
      ...entry(lights, tier).map((r) => lightPoint(r, (x) => x)),
    ];
    const { links, anchors, boxes, unsafeRest } = indexInteractions(scene, rows);
    const ids = new Set(rows.map((r) => r[9]));
    assert.equal(scene.points.length, [298, 372, 317, 391][tier]);
    for (const [id, kind, to] of scene.links) {
      assert.notEqual(id, to);
      assert.ok(links.get(id)?.some((l) => l.row[9] === to && l.kind === kind && ru[l.label]));
      assert.ok(links.get(to)?.some((l) => l.row[9] === id && l.kind === kind && ru[l.label]));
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
      const hint = interactionHint(row, links.get(row[9]) ?? [], [], unsafeRest);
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

const firstTierRows = [
  ...entry(poi, 0),
  ...entry(items, 0).items,
  ...entry(scenes, 0).points,
  ...entry(lights, 0).map((r) => lightPoint(r, (x) => x)),
];

test('the collider room has one record, three consoles and no fixed route through its secret grate', () => {
  const scene = entry(scenes, 0);
  const rows = firstTierRows;
  assert.deepEqual(
    rows.filter((r) => r[9] === 328895),
    [[11, 31, 16.69, 1.26, 'Note', 1, 1, 'Note', 'Level1_Sith_ColliderWatcher_note', 328895]],
  );
  const notes = Object.entries(survey(1).notes);
  assert.deepEqual(
    notes.filter(([, key]) => key === 'n1016'),
    [['328895', 'n1016']],
  );
  assert.deepEqual(
    rows
      .filter((r) => r[7] === 'AltarConsole')
      .map((r) => r[9])
      .sort((a, b) => Number(a) - Number(b)),
    [211170, 310302, 323404],
  );
  const grates = rows.filter((r) => r[9] === 189884);
  assert.equal(grates.length, 1);
  const grate = entry(grates, 0);
  assert.equal(grate[7], 'GrillTransition');
  assert.equal(grate[5], 1);
  const { links, anchors } = indexInteractions(scene, rows);
  assert.ok(!links.has(189884));
  assert.match(interactionHint(grate, []), /exit can change/);
  assert.deepEqual(anchors[211408], [65.49, 39.94, 1.7]);
  assert.deepEqual(anchors[196001], [47.5, 36.5, 1.22]);
  assert.deepEqual(anchors[333375], [59.48, 36.84, 2]);
});

test('the three Astral Collider controls use their scene numbers and the walkthrough names the journal record', () => {
  const heading = ru['Astral Collider console 1'];
  const recordTitle = ru['Record of the Collider Warden'];
  const device = ru['Altar console'];
  const room = ru['Astral Collider'];
  assert.ok(typeof heading === 'string' && typeof recordTitle === 'string');
  assert.ok(typeof device === 'string' && typeof room === 'string');
  assert.ok(heading.startsWith(entry(device.split(' '), 0) + ' '));
  assert.ok(heading.includes(entry(room.split(' '), 1)));
  assert.match(heading, / №\u202f1$/u);
  for (const [i, id] of [211170, 310302, 323404].entries()) {
    const control = firstTierRows.find((row) => row[9] === id);
    assert.ok(control);
    assert.equal(control[0], 21);
    assert.equal(control[4], 'Astral Collider console ' + (i + 1));
    assert.equal(ru[control[4]], heading.slice(0, -1) + (i + 1));
  }
  const step = entry(entry(places().routes, 0), 9);
  assert.equal(step[6], 'collider');
  assert.ok(step[4].includes('Record of the Collider Warden'));
  const hint = ru[step[4]];
  assert.ok(typeof hint === 'string' && hint.includes('«' + recordTitle + '»'));
});

test('Fixture directions distinguish keys, linked switches and return passages', () => {
  const scene = entry(scenes, 0);
  const rows = firstTierRows;
  const { links } = indexInteractions(scene, rows);
  for (const [a, b, forward, back] of [
    [194176, 198278, 'Requires', 'Used at'],
    [211397, 202932, 'Opens', 'Opened by'],
    [211408, 202930, 'Opens', 'Opened by'],
    [181506, 182403, 'Opens together', 'Opens together'],
    [189877, 189881, 'Leads to', 'Leads to'],
  ] as const) {
    assert.equal(links.get(a)?.find((t) => t.row[9] === b)?.label, forward);
    assert.equal(links.get(b)?.find((t) => t.row[9] === a)?.label, back);
  }
});

test('Scene layer toggles are independent of Live and keep the planner selection intact', () => {
  const enabled = new Set([0, 4, 19, 23]);
  const hidden = sceneLayers(enabled, false, false, false, false);
  assert.deepEqual([...hidden], [0, 19]);
  assert.deepEqual([...enabled], [0, 4, 19, 23]);
  const all = sceneLayers(enabled, true, true, true, true);
  for (const k of [4, 5, 6, 8, 12, 21, 22, 23]) assert.ok(all.has(k) && !isLiveGroup(k));
  assert.equal(all.has(9), false, 'retired spawn group');
  assert.equal(liveMask(all, false), 1);
  const row = entry(entry(scenes, 0).points, 0);
  const stack = refreshStack([row], 0, []);
  assert.ok(stack);
  assert.equal(stack.rows[0], row);
});

test('A projected collider excludes internal corners and never spans the camera plane', () => {
  const square: [number, number][] = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  const samples: [number, number][] = [...square, [0.2, 0.2], [1, 1], [0.3, 0]];
  const points = samples.map(([x, y]): Vec => [x, y, 0]);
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
  const expected = [[], [293508], [316376, 445118], [347970, 512582, 548062]];
  assert.deepEqual(mountedRopes, expected);
  const count = [0, 0, 0, 0];
  for (const [tier, rows] of poi.entries()) {
    const ropes = entry(expected, tier);
    const links = entry(scenes, tier).links;
    const ends = new Set<Row[9]>(ropes);
    for (const key of ropes) {
      const pair: Interactions['links'] = links.filter(([a, kind]) => a === key && kind === 'leads');
      assert.equal(pair.length, 1);
      const other = entry(pair, 0)[2];
      assert.ok(links.some(([a, kind, b]) => a === other && kind === 'leads' && b === key));
      ends.add(other);
    }

    for (const row of rows.filter((r) => r[7] === 'RopeTransition')) {
      const destinations = links
        .filter(([a]) => a === row[9])
        .map(([, kind, to]) => {
          const target = rows.find((r) => r[9] === to);
          assert.ok(target);
          assert.equal(kind, 'leads');
          return { kind, row: target, label: 'Leads to' };
        });
      const hint = interactionHint(row, destinations, mountedRopes[tier]);
      assert.ok(ru[hint]);
      assert.equal(hint.includes('already attached'), ends.has(row[9]));
      if (ends.has(row[9])) count[tier] = entry(count, tier) + 1;
    }
  }

  assert.deepEqual(count, [0, 2, 4, 6]);
});

test('Only interactive beds with confirmed door lists get rest advice', () => {
  for (const [tier, scene] of scenes.entries()) {
    const rows: Row[] = [
      ...entry(poi, tier),
      ...entry(items, tier).items,
      ...scene.points,
      ...entry(lights, tier).map((r) => lightPoint(r, (x) => x)),
    ];
    const beds = rows.filter((r) => r[7] === 'SleepingPlace');
    const { links, unsafeRest } = indexInteractions(scene, rows);
    const shelter = scene.links.filter(([, kind]) => kind === 'shelter');
    assert.equal(shelter.length, [9, 12, 9, 8][tier]);
    assert.equal(unsafeRest.size, [6, 12, 6, 3][tier]);
    assert.equal(new Set(shelter.map(([key]) => key)).size, [9, 11, 8, 8][tier]);
    for (const bed of beds) {
      const refs = links.get(bed[9]) ?? [];
      const doors = refs.filter((ref) => ref.kind === 'shelter');
      const hint = interactionHint(bed, refs, [], unsafeRest);
      if (bed[9] === 299451) {
        // Inactive duplicate at the same coordinates as the unsafe bed 292019.
        assert.equal(hint, '');
        assert.equal(doors.length, 0);
        assert.ok(!unsafeRest.has(bed[9]));
      } else if (doors.length) {
        assert.ok(!unsafeRest.has(bed[9]));
        assert.equal(hint, 'Close all linked doors before resting.');
        for (const ref of doors) {
          assert.equal(ref.row[7], 'DoorAction');
          assert.equal(ref.label, 'Close for safe rest');
          assert.equal(links.get(ref.row[9])?.find((r) => r.row === bed)?.label, 'Protects rest site');
        }
      } else {
        assert.ok(unsafeRest.has(bed[9]));
        assert.equal(hint, 'Resting here always carries a risk.');
      }
      // No data is different from a confirmed zero-length list.
      assert.equal(interactionHint(bed, []), '');
    }
  }
  for (const [tier, bed, doors] of [
    [1, 273279, [257607, 385204]],
    [2, 275868, [263290, 264787]],
  ] as const) {
    const targets: Interactions['links'] = entry(scenes, tier).links.filter(
      ([id, kind]) => id === bed && kind === 'shelter',
    );
    assert.deepEqual(
      targets.map(([, , to]) => to),
      doors,
    );
  }
});
