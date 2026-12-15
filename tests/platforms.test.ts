import assert from 'node:assert/strict';
import type { Source } from '#atlas/floor';
import { entry } from '#atlas/entry';
import {
  data as readData,
  numbers,
  geometry,
  interiors,
  survey as readSurvey,
  rasterContext,
} from '#tests/geometry-fixture';
import { test, vi } from 'vitest';
import type { TestContext } from 'vitest';
import { navigationPath } from '#atlas/floor';
import { terrain, schematic, raster } from '#atlas/surface';
import { navigation } from '#atlas/walk';

const pads: [number, number, number][][] = [
  [
    [168, 245.6, -11.95],
    [113, 216, -11.95],
    [61, 248, -11.95],
    [205, 301, -10.45],
    [223, 299, -11.3],
  ],
  [
    [74.9, 90.7, -9.97],
    [56.1, 66, -9.44],
  ],
  [
    [169, 137, -8.57],
    [178, 158, -8.57],
  ],
  [],
];

// Canvas fills the plan paths with the nonzero winding rule, in centimetres.
function below(rows: Source['outlines'], x: number, z: number) {
  const floor = rows.find(([kind]) => kind === 2);
  assert.ok(floor);
  return contains(floor[1], x, z);
}

function contains(rings: number[][], x: number, z: number) {
  let winding = 0;
  for (const ring of rings) {
    for (let j = 0, i = ring.length - 2; j < ring.length; i = j, j += 2) {
      const start = entry(ring, i),
        a = entry(ring, i + 1),
        b = entry(ring, j + 1),
        y = 100 * z;
      if (a > y !== b > y && 100 * x < start + ((entry(ring, j) - start) * (y - a)) / (b - a))
        winding += b > a ? 1 : -1;
    }
  }

  return winding !== 0;
}

// Floating spider staging pads and the adjacent room the player can enter.
const staging = [
  [2, 76.625, 87.875, 1.82, 71.83, 76.75, 0, 0.157],
  [3, 189.375, 64.875, 2.58, 183.52, 72.75, -0.67, -0.037],
  [4, 158.875, 306.875, 2.9, 148.58, 308.3, -0.3, 0.017],
] as const;

const ctx = rasterContext(20, 20);
for (const [layer, samples] of pads.entries()) {
  const tier = layer + 1;
  const { data, terrainMask, plans, outlines, serviceFaces } = geometry(tier);
  const survey = readSurvey(tier);
  test('tier ' + tier + ' keeps service geometry out of the floor and the 3D minimap', () => {
    const full = terrain(data, terrainMask, survey);
    const relief = schematic(data, terrainMask, survey, [], [], []);
    assert.deepEqual(full.xyz.slice(0, full.floorCount), relief.xyz.slice(0, relief.floorCount));
    const nav = navigation(full);
    const pick = (ox: number, oy: number, h: number) =>
      raster(
        ctx,
        relief,
        { X: 10, Y: 10, cos: 1, sin: 0, tilt: 1, rise: 0, stretch: 1, scale: 20, ox, oy },
        h + 0.3,
        true,
      )(10, 10);
    for (const [x, z, h] of samples) {
      assert.equal(below(plans[0], x, z), false);
      assert.equal(below(outlines, x, z), false);
      assert.equal(nav.ground(x, z, h, 0.4), null);
      assert.equal(pick(x, z, h), null);
    }

    for (const [level, x, z, h, nearX, nearZ, markerY, floorY] of staging) {
      if (tier !== level) continue;
      for (const rows of [plans[0], outlines]) {
        const upper = rows.find(([kind]) => kind === 3);
        assert.ok(upper);
        assert.equal(contains(upper[1], x, z), false);
      }
      assert.equal(nav.ground(x, z, h), null);
      assert.equal(pick(x, z, h), null);
      const foot = nav.snap(x, z, h);
      assert.ok(foot && Math.abs(foot[1]) < 1.1);
      const arrival = nav.snap(nearX, nearZ, markerY);
      assert.ok(arrival && Math.abs(arrival[1] - floorY) < 0.002);
      assert.ok(Math.hypot(arrival[0] - nearX, arrival[2] - nearZ) < 0.2);
    }

    const omitted = new Set(serviceFaces);
    assert.equal(omitted.size, serviceFaces.length);
    assert.equal(serviceFaces.filter((i) => entry(entry(data, i), 0) < -160).length, [158, 124, 182, 128][layer]);
    const upper = serviceFaces.filter((i) => entry(entry(data, i), 0) > 160);
    assert.equal(upper.length, [0, 95, 15, 23][layer]);
    assert.equal(terrainMask.length, [8295, 12547, 7340, 7193][layer]);
    assert.ok(terrainMask.every((i) => !omitted.has(i) && data[i]));
    assert.ok(serviceFaces.every((i) => Math.abs(entry(entry(data, i), 0)) > 160));

    // The rope room and tower have real floors below ordinary play space.
    if (tier === 1)
      for (const [x, z, h] of [
        [88, 218, -8.0753],
        [247, 198, -12.9149],
      ] as const) {
        assert.ok(below(plans[0], x, z));
        assert.ok(below(outlines, x, z));
        const ground = nav.ground(x, z, h, 0.4);
        const hit = pick(x, z, h);
        assert.ok(ground !== null && Math.abs(ground - h) < 0.001);
        assert.ok(hit && Math.abs(hit[2] - h) < 0.001);
      }
  });
}

function recordTriangles(t: TestContext) {
  const triangles: number[][] = [];
  vi.stubGlobal(
    'Path2D',
    class {
      moveTo(x: number, y: number) {
        triangles.push([x, y]);
      }
      lineTo(x: number, y: number) {
        entry(triangles, triangles.length - 1).push(x, y);
      }
      closePath() {}
    },
  );
  t.onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  return triangles;
}

test('stacked navigation fragments add instead of canceling, while empty clips and masked faces stay out', (t) => {
  const triangles = recordTriangles(t);
  const shape = [0, 0, 300, 0, 300, 300, 0, 300];
  const data = [0, -161, 161, 160, -160].map((h) => [h, 0, ...shape]);
  const clip = { 1: [0, 0, -161, 300, 300, -161, 300, 0, -161], 3: [] };
  const source = { data, clip, mask: [0, 1, 3, 4] };
  const first = [0, 0, 3, 0, 3, 3],
    second = [0, 0, 3, 3, 0, 3];
  for (const [filter, expected] of [
    [first, second, first, first, second],
    [first, second, first, second],
    [first],
    [],
  ].entries()) {
    triangles.length = 0;
    navigationPath(source, filter);
    assert.deepEqual(triangles, expected);
  }
});

test('the Bell shaft and its supports stay closed to walking while the outer ring remains open', (t) => {
  const triangles = recordTriangles(t);
  const { data, terrainMask: mask } = geometry(1);
  const { clip } = readSurvey(1);
  for (const filter of [0, 1, 2, 3]) {
    triangles.length = 0;
    navigationPath({ data, mask, clip }, filter);
    const rings = triangles.map((tri) => tri.map((n) => Math.round(n * 100)));
    const inside = (x: number, z: number) => contains(rings, x, z);
    for (const x of [127.25, 129.5, 131.75]) assert.equal(inside(x, 242.5), false);
    for (const z of [239.4, 245.6]) assert.equal(inside(129.5, z), filter < 2);
    if (filter === 2) {
      for (const [x, z] of entry(pads, 0)) assert.equal(inside(x, z), false);
      assert.ok(inside(88, 218));
      assert.ok(inside(247, 198));
    }
  }
});

test('the barracks landing supports both items but does not bridge the broken corridor', () => {
  const { data, terrainMask, plans, outlines } = geometry(1);
  const survey = readSurvey(1);
  const nav = navigation(terrain(data, terrainMask, survey));
  const relief = schematic(data, terrainMask, survey, [], [], []);
  const items = entry(interiors(), 0).items;
  for (const id of [185970, 310919]) {
    const row = items.find((r) => r[9] === id);
    assert.ok(row);
    const [, x, z, height] = row;
    const ground = nav.ground(x, z, height, 0.4);
    assert.ok(ground !== null && Math.abs(ground) < 0.11, `missing floor at #${id}`);
    const hit = raster(
      ctx,
      relief,
      { X: 10, Y: 10, cos: 1, sin: 0, tilt: 1, rise: 0, stretch: 1, scale: 20, ox: x, oy: z },
      2,
      true,
    )(10, 10);
    assert.ok(hit && Math.abs(hit[2]) < 0.11);
  }
  for (const rows of [plans[0], outlines]) {
    const main = rows.find(([kind]) => kind === 1);
    assert.ok(main);
    assert.ok(contains(main[1], 219.5, 340));
    assert.ok(!contains(main[1], 219.5, 330.5));
  }
  for (const x of [217.65, 221.35]) assert.ok(contains(survey.walls, x, 339));
  assert.ok(!contains(survey.walls, 219.5, 336.6));
  assert.ok(!contains(survey.tiles, 219.5, 330.5));
  assert.equal(nav.ground(219.5, 330.5, 0, 1), null);
});

test('tier IV keeps Walk and relief picks between the stair walls at both portals', () => {
  const { data, terrainMask } = geometry(4);
  const survey = readSurvey(4);
  const nav = navigation(terrain(data, terrainMask, survey));
  const backing = readData('backing-4');
  assert.ok(numbers(backing));
  const relief = schematic(data, terrainMask, survey, [], [], backing);
  const pick = (ox: number, oy: number) =>
    raster(
      ctx,
      relief,
      { X: 10, Y: 10, cos: 1, sin: 0, tilt: 1, rise: 0, stretch: 1, scale: 20, ox, oy },
      6,
      true,
    )(10, 10);
  for (const [x, z] of [
    [216.08, 365.77],
    [216.125, 289.125],
    [209.375, 365.625],
    [209.375, 288.625],
    [216.2, 371.6],
    [215.15, 281.1],
    [210.125, 281.375],
  ] as const) {
    const foot = nav.snap(x, z, 0);
    assert.ok(foot && Math.abs(foot[0] - 212.63) < 1.4, 'Walk outside stairs at ' + [x, z].join());
    assert.equal(nav.ground(x, z, 0), null);
    assert.equal(pick(x, z), null);
  }
  // Wall backing must stop at the outside edge of the museum entrance.
  assert.equal(pick(208.43, 363.43), null);
  assert.equal(pick(215.85, 368.85), null);
  // The upper flights are the only floors here. Walk from below and
  // click from above. Both must reach the same flight.
  for (const z of [279.6, 375]) {
    assert.equal(nav.ground(212.63, z, 0, 1.5), null);
    const foot = nav.snap(212.63, z, 0);
    const step = pick(212.63, z);
    assert.ok(foot && foot[1] > 3 && step && Math.abs(step[2] - 3.6) < 0.4);
  }
  // Lift_Portal and Museum_Portal lead up in opposite directions.
  for (const [z, direction] of [
    [293.28, -1],
    [361.28, 1],
  ] as const) {
    const foot = nav.snap(212.63, z, 0);
    assert.ok(foot && foot[0] === 212.63 && foot[2] === z && Math.abs(foot[1]) < 0.1);
    const top = nav.advance(foot, 0, 17 * direction);
    assert.ok(top[1] > 4.7 && Math.abs(top[2] - z - 17 * direction) < 0.01);
    const step = pick(212.63, z + 10 * direction);
    assert.ok(step && Math.abs(step[2] - 2.5) < 0.35);
  }
  // The room east of the museum touches one discarded face at a vertex.
  assert.notEqual(nav.ground(218, 358, 0), null);
  assert.ok(pick(218, 358));
});

test('the barracks relief shows the whole broken slab without closing its seams', () => {
  const { data, terrainMask } = geometry(1);
  const backing = readData('backing-1');
  assert.ok(numbers(backing));
  const relief = schematic(data, terrainMask, readSurvey(1), [], [], backing);
  const nav = navigation(relief.scene);
  const pick = (ox: number, oy: number) =>
    raster(
      ctx,
      relief,
      { X: 10, Y: 10, cos: 1, sin: 0, tilt: 1, rise: 0, stretch: 1, scale: 150, ox, oy },
      2,
      false,
    )(10, 10);
  // The northern 46 cm of #215308 lie outside the usual plan margin.
  for (const [x, z] of [
    [218.1, 334.8],
    [218.1, 335.58],
    [220.1, 335.86],
  ] as const) {
    const hit = pick(x, z);
    assert.ok(hit && Math.abs(hit[2]) < 0.001, 'missing floor at ' + [x, z]);
    assert.equal(nav.ground(x, z, 0, 1), null);
  }
  // A 5 cm joint, the notch between the other tiles and the chasm.
  for (const [x, z] of [
    [218.1, 336.045],
    [219.5, 335.45],
    [218.1, 334.6],
    [219.5, 330.5],
  ] as const)
    assert.equal(pick(x, z), null);
});
