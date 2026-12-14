import { test } from 'vitest';
import assert from 'node:assert/strict';
import { data, interiors, numbers, pointTiers, record, row } from '#tests/geometry-fixture';
import type { Interactions, Marker, Vec } from '#atlas/interactions';
import type { Light, Row } from '#atlas/map-layers';
import { lightPoint } from '#atlas/map-layers';
import { indexInteractions, markerQuery, projectedMarkers } from '#atlas/interactions';

const counts = [
  [10, 41, 190, 63, 149],
  [8, 55, 249, 68, 228],
  [7, 30, 232, 55, 205],
  [14, 78, 268, 45, 340],
];
type Link = Interactions['links'][number];
const relations: Record<Link[1], [number[], number[]]> = {
  calls: [[23], [22]],
  paired: [[4], [4]],
  leads: [[5], [5]],
  hatch: [[5], [12]],
  triggers: [[6], [8]],
  disarms: [[6], [6]],
  unlocks: [[6], [12]],
  opens: [[6, 10, 21], [12]],
  requires: [
    [10, 12, 21],
    [11, 13],
  ],
  moves: [[6], [21]],
  activates: [[6], [10, 16, 17, 18]],
};

function link(value: unknown): value is Link {
  const id = (v: unknown) => typeof v === 'string' || Number.isInteger(v);
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    id(value[0]) &&
    typeof value[1] === 'string' &&
    Object.hasOwn(relations, value[1]) &&
    id(value[2])
  );
}
function vector(value: unknown): value is Vec {
  return numbers(value) && value.length === 3;
}
function sceneData(value: unknown): value is Interactions & { points: Row[] } {
  return (
    record(value) &&
    Array.isArray(value.points) &&
    value.points.every(row) &&
    Array.isArray(value.links) &&
    value.links.every(link) &&
    record(value.anchors) &&
    Object.values(value.anchors).every(vector) &&
    record(value.boxes) &&
    Object.values(value.boxes).every(
      (boxes) => Array.isArray(boxes) && boxes.every((box: unknown) => Array.isArray(box) && box.every(vector)),
    )
  );
}
const activations: ReadonlySet<string> = new Set([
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
] satisfies Light[6][]);
function light(value: unknown): value is Light {
  return (
    Array.isArray(value) &&
    value.length === 8 &&
    value.slice(0, 4).every(Number.isFinite) &&
    typeof value[4] === 'string' &&
    ['lit', 'off', 'unknown'].includes(value[5]) &&
    typeof value[6] === 'string' &&
    activations.has(value[6]) &&
    (value[7] === null || numbers(value[7]))
  );
}
function tierLights(value: unknown): value is Light[] {
  return Array.isArray(value) && value.every(light);
}
const scenes = data('interactions');
const poi = pointTiers();
const loot = interiors();
const lights = data('lights');
assert.ok(Array.isArray(scenes) && scenes.every(sceneData) && scenes.length === counts.length);
assert.ok(Array.isArray(lights) && lights.every(tierLights) && lights.length === scenes.length);

for (const [tier, scene] of scenes.entries()) {
  const rows: Row[] = [
    ...poi[tier],
    ...loot[tier].items,
    ...scene.points,
    ...lights[tier].map((r) => lightPoint(r, (x) => x)),
  ];

  test('Scene inventory, transforms and directed relationships on tier ' + (tier + 1), () => {
    const { links } = indexInteractions(scene, rows);
    const totals = [4, 21, 22, 23].map((group) => rows.filter((r) => r[0] === group).length);
    assert.deepEqual([...totals, scene.links.length], counts[tier]);
    assert.equal(new Set(scene.links.map((r) => JSON.stringify(r))).size, scene.links.length);
    if (tier === 3) {
      // Both directions must exist for the lift and museum portal pairs in 0.4.0.2.
      for (const [a, b] of [
        [396239, 544412],
        [411214, 544413],
      ]) {
        assert.ok(scene.links.some(([from, kind, to]) => from === a && kind === 'leads' && to === b));
        assert.ok(scene.links.some(([from, kind, to]) => from === b && kind === 'leads' && to === a));
      }
    }
    for (const row of rows) {
      assert.ok(row.slice(1, 4).every(Number.isFinite));
      const anchor = scene.anchors[row[9]];
      if (anchor) assert.ok(Math.hypot(...anchor.map((v, i) => v - [row[1], row[2], row[3]][i])) <= 5);
    }

    for (const [from, kind, to] of scene.links) {
      const [sources, targets] = relations[kind];
      const target = links.get(from)?.find((l) => l.kind === kind && l.row[9] === to);
      const source = links.get(to)?.find((l) => l.kind === kind && l.row[9] === from);
      assert.ok(source && target);
      assert.ok(sources.includes(source.row[0]), [from, kind, to, source.row[0]].join(' '));
      assert.ok(targets.includes(target.row[0]), [from, kind, to, target.row[0]].join(' '));
      if (kind === 'paired') {
        assert.ok(scene.links.some(([a, rel, b]) => a === to && b === from && rel === kind));
      }
    }
  });
}

function candidateSuite(value: unknown): value is {
  cases(tier: number, select: typeof markerQuery): unknown;
} {
  return record(value) && typeof value.cases === 'function';
}

for (let tier = 0; tier < 4; tier++) {
  test(
    'Explorer preserves distance, priority, clipping and ties across 600 camera queries on tier ' + (tier + 1),
    async () => {
      const bench: unknown = await import(new URL('../bench/candidates.mjs', import.meta.url).href);
      assert.ok(candidateSuite(bench));
      const result = bench.cases(tier, markerQuery);
      assert.ok(record(result) && Array.isArray(result.queries));
      assert.equal(result.queries.length, 600);
    },
  );
}

test('Explorer keeps strict radius boundaries, target priority and height clipping', () => {
  const p = { x: 0, y: 0, z: 0 };
  const points = [-18, 18, 17.999, -17.999, 0].map((x, id) => ({ x, y: 0, z: 0, id, group: 4 }));
  const query = markerQuery(points, []);
  assert.deepEqual(query(p, 18, 0, false, null, null), [points[4], points[2], points[3]]);
  assert.deepEqual(query(p, 18, 0, false, null, points[3]), [points[3], points[4], points[2]]);
  assert.deepEqual(query(p, 18, -0.1, false, null, null), []);
  assert.deepEqual(query(p, 18, 0, true, null, null), []);
});

test('The full-tier query includes enabled points, notes and hero without the local distance limit', () => {
  const p = { x: 0, y: 0, z: 0 };
  for (const [tier, scene] of scenes.entries()) {
    const rows: Row[] = [
      ...poi[tier],
      ...loot[tier].items,
      ...scene.points,
      ...lights[tier].map((r) => lightPoint(r, (x) => x)),
    ];
    const points: Marker[] = rows.map(([group, x, z, y, , , , , , id]) => ({ group, x, z, y, id }));
    const note = { x: 150, y: 0, z: 160, note: true };
    const hero = { x: 200, y: 0, z: 240, hero: true };
    const query = markerQuery<Marker>([...points, note]);
    const overview = query(p, 18, 70, true, null, null, hero);
    assert.equal(overview.length, points.length + 2);
    assert.deepEqual(new Set(overview), new Set([...points, note, hero]));
    assert.ok(query(p, 18, 0, true, null, null, hero).every((a) => a.y <= 0));
  }
});

test('Discarding offscreen markers before sorting preserves visible order and never reuses a previous view', () => {
  const origin = { x: 0, y: 0, z: 0 };
  const points = [-120, -119, -24, -24, 0, 24, 119, 120].map((x, id) => ({
    ...origin,
    x,
    id,
    group: 4,
  }));
  const goal = points[2];
  const waypoint = { ...points[5], id: 11 };
  const hero = { ...origin, hero: true };
  const query = markerQuery<Marker>(points);
  const args = [origin, 120, 0, false, goal, waypoint, hero, waypoint] as const;
  const exact = query(...args);
  for (const visible of [(p: Marker) => p.x >= 0, (p: Marker) => p.x <= 0, () => false, () => true]) {
    const calls: Marker[] = [];
    const result = query(...args, (p) => {
      calls.push(p);

      return visible(p);
    });
    assert.deepEqual(result, exact.filter(visible));
    assert.equal(calls.length, exact.length);
    assert.deepEqual(new Set(calls), new Set(exact));
  }
});

test('Projected coordinates belong to the current frame, including pins sharing a position', () => {
  const origin = { x: 0, y: 0, z: 0 };
  const points = [{ ...origin }, { ...origin }, { ...origin, x: 1 }];
  const query = markerQuery(points);
  for (const hidden of points) {
    let projections = 0;
    const view = projectedMarkers((p) => {
      projections++;

      return p === hidden ? null : [points.indexOf(p), p.z];
    });
    const selected = query(origin, 120, 70, false, null, null, null, null, view.accept);
    assert.deepEqual(
      selected,
      points.filter((p) => p !== hidden),
    );
    assert.equal(projections, points.length);
    assert.equal(view.pixels.has(hidden), false);
    for (const p of selected) assert.deepEqual(view.pixels.get(p), [points.indexOf(p), p.z]);
  }
});
