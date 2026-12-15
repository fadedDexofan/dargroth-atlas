import assert from 'node:assert/strict';
import { test } from 'vitest';
import { data, geometry, numbers, rasterContext, survey } from '#tests/geometry-fixture';
import { schematic, raster } from '#atlas/surface';
import { navigation } from '#atlas/walk';

const ctx = rasterContext(20, 20);

// The export contains ground in the guardhouse and camp but no walkable
// polygon. Nearby shafts and breaks have neither. Keep them distinguishable.
test.each([
  [
    1,
    [
      [104.82, 168.43],
      [96.85, 165.5],
      [95.75, 167],
      [104.1, 177.35],
      [113.9, 249.25],
      [218.35, 172.54],
    ],
    [
      [106.8, 198.5],
      [128, 218],
      [128, 223],
      [135, 235],
      [129.5, 242.5],
      [51.5, 210.5],
      [91.5, 214.5],
      [101.5, 234.5],
    ],
  ],
  // The broken ATW1 lip ends at X78.5898. Three centimetres span the edge.
  [
    2,
    [
      [78.6, 189.91],
      [178.05, 122.54],
    ],
    [
      [78.57, 189.91],
      [76.625, 87.875],
    ],
  ],
  [3, [[163.87, 96.97]], [[189.375, 64.875]]],
  [
    4,
    [
      [161.67, 81.5],
      [141.22, 202.66],
      [184.88, 77.49],
    ],
    [
      [158.875, 306.875],
      [216.08, 365.77],
      [216.125, 289.125],
    ],
  ],
] as const)('tier %i draws measured relief without extending Walk or filling openings', (tier, floors, gaps) => {
  const { data: faces, terrainMask } = geometry(tier);
  const backing = data('backing-' + tier);
  assert.ok(numbers(backing));
  const model = schematic(faces, terrainMask, survey(tier), [], [], backing);
  const nav = navigation(model.scene);
  const pick = (ox: number, oy: number) =>
    raster(
      ctx,
      model,
      { X: 10, Y: 10, cos: 1, sin: 0, tilt: 1, rise: 0, stretch: 1, scale: 80, ox, oy },
      6,
      true,
    )(10, 10);
  for (const [x, z] of floors) {
    assert.equal(pick(x, z)?.[2], 0, 'missing floor at ' + [x, z].join());
    assert.equal(nav.ground(x, z, 0, 0.35), null, 'unexpected Walk path at ' + [x, z].join());
  }
  for (const [x, z] of gaps) assert.equal(pick(x, z), null, 'filled opening at ' + [x, z].join());
});

test('the broken corridor and nearby halls show sloping stone at measured heights but leave the drop open', () => {
  const { data: faces, terrainMask } = geometry(1);
  const backing = data('backing-1');
  assert.ok(numbers(backing));
  const section = survey(1);
  const model = schematic(faces, terrainMask, section, [], [], backing);
  const pick = (ox: number, oy: number, walls: boolean, tilt = 1) =>
    raster(
      ctx,
      model,
      { X: 10, Y: 10, cos: 1, sin: 0, tilt, rise: Math.sqrt(1 - tilt * tilt), stretch: 1, scale: 80, ox, oy },
      6,
      walls,
      false,
    )(10, 10);
  // Vertical rays against the unrounded upper ATW1 triangles, in metres.
  for (const [x, z, h] of [
    [106, 197, -0.548],
    [108, 200, -0.324],
    [137, 240, -0.393],
    [128.06, 226.99, -0.285],
  ] as const) {
    const hit = pick(x, z, false);
    assert.ok(hit && Math.abs(hit[2] - h) < 0.002, 'wrong slab at ' + [x, z].join());
  }
  // The lip at Z231.81 is visible only at an angle and follows Walls.
  const edge = pick(139.18, 231.99, true, 0.8);
  assert.ok(edge && Math.abs(edge[2] + 0.24) < 0.001);
  assert.equal(pick(139.18, 231.99, false, 0.8), null);
});

test('a broken stone at the recessed backing height retains its own elevation', () => {
  const brokenFloor = { deck: [0, 0, -65, 1000, 0, -65, 0, 1000, -65], rims: [] };
  const section = { clip: {}, slopes: {}, walls: [], stairs: [], tiles: [], caps: [], deck: [], brokenFloor };
  const model = schematic([], [], section, [], [], [200, 200, 300, 200, 200, 300]);
  assert.equal(model.diagram[2], 0);
  assert.equal(model.diagram[11], Math.fround(-0.065));
});
