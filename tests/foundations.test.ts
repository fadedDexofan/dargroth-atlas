import { colliderRoom } from '#atlas/scenery';
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { rooms } from '#atlas/rooms';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { entry } from '#atlas/entry';
import { data, geometry, numbers, survey } from '#tests/geometry-fixture';
import { campRecesses, foundations, nestSurface, terrainBatches } from '#atlas/foundations';
import { schematic, terrain } from '#atlas/surface';
import { navigation } from '#atlas/walk';

function covers(v: ArrayLike<number>, x: number, z: number) {
  for (let i = 0; i < v.length; i += 9) {
    const ax = entry(v, i),
      az = entry(v, i + 2),
      dx = entry(v, i + 3) - ax,
      dz = entry(v, i + 5) - az,
      ex = entry(v, i + 6) - ax,
      ez = entry(v, i + 8) - az;
    const d = dx * ez - ex * dz;
    if (Math.abs(d) < 1e-9) continue;
    const u = ((x - ax) * ez - (z - az) * ex) / d,
      w = (dx * (z - az) - dz * (x - ax)) / d;
    if (u >= -1e-6 && w >= -1e-6 && u + w <= 1 + 1e-6) return true;
  }

  return false;
}

test('camp sight lines at X109.4 Z243.6: west wall, ground cutouts and east nest', () => {
  const g = geometry(1),
    m = terrain(g.data, g.terrainMask, survey(1)),
    nav = navigation(m);
  const { stone, mound, core } = foundations(1, m, nav.ground);
  for (const [x, z] of [
    [106.25, 242.59],
    [113.9, 249.25],
    [110, 243.8],
    [111.15, 244.45],
    [115.7, 241.9],
  ] as const) {
    assert.equal(nav.ground(x, z, 0, 0.35), null);
    assert.ok(covers(stone, x, z), [x, z].join());
  }

  // The original lower triangle belongs to the creature pad under the
  // camp. Keep its source height while excluding it from player navigation.
  const source = navigation(terrain(g.data, [137], survey(1)));
  const pad = source.ground(111.15, 244.45, 0);
  assert.ok(pad !== null && Math.abs(pad + 11.95) < 0.001);
  assert.ok(g.serviceFaces.includes(137));
  assert.ok(!g.terrainMask.includes(137));
  assert.equal(nav.ground(111.15, 244.45, 0), null);
  assert.ok(covers(core, 115.6, 242.5));
  for (const [x, z] of [
    [70.2, 208.5],
    [111.5, 255],
    [114, 244.5],
    [114, 216.5],
    [189, 208.5],
  ] as const) {
    assert.ok(nestSurface(1, x, 2, z) && covers(mound, x, z));
    assert.equal(nestSurface(1, x, -12, z), false);
    assert.equal(nestSurface(2, x, 2, z), false);
  }
});
test.each([1, 2, 3, 4])('tier %i keeps the original height and navigation buffers', (i) => {
  const g = geometry(i),
    m = terrain(g.data, g.terrainMask, survey(i));
  const original = structuredClone(m);
  const { stone, mound, core } = foundations(i, m, navigation(m).ground);
  assert.deepEqual(m, original);
  assert.ok(stone.length > 0);
  for (const v of [stone, mound, core]) assert.ok(v.length % 9 === 0 && v.every(Number.isFinite));
  if (i > 1) assert.equal(mound.length + core.length, 0);
});
test('a long wall ending at a drop has no infill over the void or the opposite side', () => {
  const wall = {
    floorCount: 0,
    wallStart: 0,
    propStart: 8,
    xyz: [0, 0, 1.1, 0, 0, 0, 6, 0, 1.1, 6, 0, 0],
    faces: [0, 2, 3, 2, 0, 3, 1, 2],
  };
  const { stone } = foundations(2, wall, (x, z) => (x < 3 && z > 0 ? 0.1 : null));
  assert.ok(covers(stone, 1, 0.4));
  assert.ok(!covers(stone, 1, -0.4) && !covers(stone, 5, 0.4) && !covers(stone, 1, 1.2));
});

test('structural backing covers both corner gaps and preserves the elevator shaft', () => {
  const v = data('backing-1');
  assert.ok(numbers(v));
  const support: number[] = [];
  for (let i = 0; i < v.length; i += 2) support.push(entry(v, i) / 100, -0.065, entry(v, i + 1) / 100);
  for (const [x, z] of [
    [116.5, 239.5],
    [116.97, 239],
    [95, 245.5],
    [93.44, 244.2],
    [95.4, 244.6],
  ] as const)
    assert.ok(covers(support, x, z));
  for (const [x, z] of [
    [101.5, 234.5],
    [100, 236],
    [101, 233],
  ] as const)
    assert.ok(!covers(support, x, z));
});

test('streamed terrain shows camp paths while preserving the elevator and the lower spawn pad', () => {
  const g = geometry(1),
    backing = data('backing-1');
  assert.ok(numbers(backing));
  const model = terrain(g.data, g.terrainMask, survey(1), [], backing);
  const nav = navigation(model);
  const patches = terrainBatches(1, model);
  const shown = (x: number, z: number) => patches.some(({ xyz }) => covers(xyz, x, z));
  for (const [x, z] of [
    [109.36, 243.6],
    [109.8, 242.3],
    [109, 247],
  ] as const) {
    assert.ok(nav.ground(x, z, 0, 0.35) !== null);
    assert.ok(shown(x, z), 'invisible path at ' + x + ',' + z);
  }
  for (const [x, z] of [
    [101.5, 234.5],
    [100, 236],
    [101, 233],
    [109, 241],
    [114, 234],
    [116, 238],
    [111.15, 244.45],
  ] as const)
    assert.equal(shown(x, z), false, 'unexpected camp patch at ' + x + ',' + z);
  assert.equal(nav.ground(111.15, 244.45, 0), null);
});

test.each([1, 2, 3, 4])('tier %i world patches reuse the masked surface without changing navigation', (tier) => {
  const g = geometry(tier),
    backing = data('backing-' + tier);
  assert.ok(numbers(backing));
  const model = terrain(g.data, g.terrainMask, survey(tier), [], backing);
  const copy = structuredClone(model);
  const patches = terrainBatches(tier, model);
  assert.deepEqual(model, copy);
  assert.equal(patches.length, tier === 1 ? 1 : 0);
  for (const { xyz, indices, spatial } of patches) {
    assert.equal(xyz.length, indices.length * 3);
    for (let i = 0; i < xyz.length; i += 3) {
      const x = entry(xyz, i),
        z = entry(xyz, i + 2);
      assert.ok(z >= 238.5 && z <= 258.5 && x <= 117.5 && x >= (z < 242.5 ? 109.5 : z < 246.5 ? 105.5 : 97.5));
    }
    assert.equal(spatial.faces.length * 3, indices.length);
    assert.ok(indices.every((v, i) => v === i));
    assert.ok(xyz.every((v, i) => Number.isFinite(v) && (i % 3 !== 1 || (v < 0 && v > -0.1))));
  }
});

test('a tier I shaft, high platform or absent walk surface cannot generate a camp floor', () => {
  const g = geometry(1);
  const source = terrain(g.data, [137], survey(1));
  assert.deepEqual(terrainBatches(1, source), []);
  const above = terrain([[220, 1, 10900, 24300, 11000, 24300, 11000, 24400]], [0], {
    slopes: {},
    clip: {},
    deck: [],
    tiles: [],
    walls: [],
    caps: [],
    stairs: [],
  });
  assert.deepEqual(terrainBatches(1, above), []);
  assert.deepEqual(terrainBatches(1, { xyz: [], faces: [], floorCount: 0, wallStart: 0, propStart: 0 }), []);
});

test('the two tier I camp web recesses have rock behind them, without a new walking surface', () => {
  const g = geometry(1);
  const model = terrain(g.data, g.terrainMask, survey(1));
  const original = structuredClone(model);
  const [stone] = campRecesses(1, model);
  assert.ok(stone);
  assert.equal(stone.kind, 1);
  for (const [x, z] of [
    [111.15, 244.45],
    [112.5, 244.5],
    [111.5, 254],
    [114.8, 246.6],
    [108.6, 256.9],
  ] as const)
    assert.ok(covers(stone.xyz, x, z), 'missing rubble at ' + x + ',' + z);
  for (const [x, z] of [
    [101.5, 234.5],
    [115.5, 238],
    [109.3, 244.4],
    [116.2, 257.2],
  ] as const)
    assert.ok(!covers(stone.xyz, x, z));
  assert.deepEqual(model, original);
  assert.deepEqual(campRecesses(2, model), []);
  assert.deepEqual(campRecesses(1, terrain(g.data, [137], survey(1))), []);
});

test.each([
  [1, 206.1667, 181.3, 101.5, 234.5],
  [2, 163.1967, 204.5733, 38.0643, 180.4564],
  [3, 298.5267, 222.85, 94.64, 121.74],
  [4, 36.4933, 301.29, 192.63, 335.28],
] as const)(
  'tier %i terrain pack covers its missing path and leaves the opening clear',
  (tier, x, z, shaftX, shaftZ) => {
    const payload = gunzipSync(readFileSync(new URL('../web/data/v0.4/terrain-' + tier + '.bin', import.meta.url)));
    const g = geometry(tier);
    const nav = navigation(terrain(g.data, g.terrainMask, survey(tier)));
    const v: number[] = [];
    let batches = 0;
    rooms(Uint8Array.from(payload).buffer, tier, (xyz, indices, kind) => {
      batches++;
      assert.equal(kind, 2);
      for (const p of indices) {
        assert.ok(p * 3 + 2 < xyz.length);
        const h = entry(xyz, 3 * p + 1) + 0.145;
        assert.ok(h >= (tier === 2 ? -0.63001 : -0.40001) && h <= (tier === 2 ? 0.47001 : 0.42001));
        v.push(entry(xyz, 3 * p), entry(xyz, 3 * p + 1), entry(xyz, 3 * p + 2));
      }
    });
    assert.ok(batches > 0 && batches <= 50);
    // Check the original gradient even after splitting a triangle around
    // an existing mesh. All three interior samples must match within 1 mm.
    for (let i = 0; i < v.length; i += 9) {
      for (const j of [0, 3, 6]) {
        const sample = (axis: number) =>
          (entry(v, i + axis) + entry(v, i + axis + 3) + entry(v, i + axis + 6) + entry(v, i + j + axis)) / 4;
        const h = sample(1) + 0.145;
        assert.notEqual(nav.ground(sample(0), sample(2), h, 0.001), null, 'outside masked nav at ' + i);
      }
    }
    assert.ok(covers(v, x, z));
    assert.equal(covers(v, shaftX, shaftZ), false);
    if (tier === 4) {
      assert.equal(covers(v, 197.875, 116.625), false);
      assert.equal(covers(v, 209.125, 118.875), false);
      assert.equal(covers(v, 158.125, 305.375), false);
    }
    if (tier === 2) {
      assert.ok(covers(v, 108.65, 224.65));
      assert.ok(covers(v, 138.75, 213.65));
      assert.ok(covers(v, 54.05, 74.95));
    }
    if (tier === 3) {
      assert.ok(covers(v, 186.84, 186.33));
      assert.ok(covers(v, 170.19, 82.19));
    }
  },
);

test('Astral Collider has a room around step 10 and leaves the capsule and three consoles clear', () => {
  const g = geometry(1);
  const backing = data('backing-1');
  assert.ok(numbers(backing));
  const model = terrain(g.data, g.terrainMask, survey(1), [], backing);
  const { ground } = navigation(model);
  const room = colliderRoom(1, model, ground);
  const floor = room.find((p) => p.kind === 2);
  const walls = room.find((p) => p.kind === 0);
  assert.ok(floor && walls);
  for (const batch of room) {
    assert.equal(batch.spatial.faces.length, batch.indices.length / 3);
    for (let i = 0; i < batch.xyz.length; i += 3) {
      assert.ok(entry(batch.xyz, i) < 80 && entry(batch.xyz, i + 2) < 55);
    }
  }
  for (const [x, z] of [
    [44.875, 19.625],
    [43.5, 20.5],
    [45.5, 23],
    [62.14, 39.23],
  ] as const)
    assert.ok(covers(floor.xyz, x, z), 'missing floor at ' + x + ',' + z);
  for (const [x, z] of [
    [45.5, 20.5],
    [44.5318, 18.8229],
    [44.5317, 22.177],
    [47.4365, 20.5],
  ] as const)
    assert.ok(!covers(floor.xyz, x, z), 'covered fixture at ' + x + ',' + z);
  // The wall survey has a hollow inner ring at 33.65,25.
  assert.ok(!covers(walls.xyz, 33.65, 25));
  assert.ok(covers(walls.xyz, 44, 13.6));
  assert.ok(covers(floor.xyz, 42.825, 19.425), 'small gap west of the capsule');
  assert.ok(covers(floor.xyz, 63, 40), 'gap under the plinth beside box 306701');
  assert.deepEqual(colliderRoom(2, model, ground), []);
});

test('all four altar footprints match the clipped navigation edges and remain outside the walkable floor', () => {
  const g = geometry(1);
  const model = terrain(g.data, g.terrainMask, survey(1));
  const { ground } = navigation(model);
  const fixture = colliderRoom(1, model, ground).find((p) => p.kind === 5);
  assert.ok(fixture, 'missing fixture footprints');
  for (const [x, z] of [
    [45.5, 20.5],
    [44.5318, 18.8229],
    [44.5317, 22.177],
    [47.4365, 20.5],
  ] as const) {
    assert.ok(covers(fixture.xyz, x, z));
    assert.equal(ground(x, z, 0), null);
  }
  const edges = new Set<string>();
  const key = (x: number, z: number) => [Math.round(x * 100), Math.round(z * 100)].join(',');
  for (let i = 0; i < model.wallStart; i += 4) {
    const pts = [0, 1, 2].map((j) => entry(model.faces, i + j) * 3);
    if (entry(pts, 0) >= model.floorCount) break;
    for (const [j, a] of pts.entries()) {
      const b = entry(pts, (j + 1) % 3);
      const edge = [
        key(entry(model.xyz, a), entry(model.xyz, a + 1)),
        key(entry(model.xyz, b), entry(model.xyz, b + 1)),
      ]
        .sort()
        .join('/');
      if (edges.has(edge)) edges.delete(edge);
      else edges.add(edge);
    }
  }
  let rims = 0;
  const v = fixture.xyz;
  assert.equal(v.length, 43 * 27);
  for (let j = 0; j < v.length; j += 27) {
    for (const offset of [j, j + 3]) {
      const x = entry(v, offset),
        z = entry(v, offset + 2);
      const height = ground(x, z, 0);
      assert.ok(height !== null);
      const expected = Math.abs(height - 0.11) < 0.18 ? -0.005 : height - 0.11;
      assert.ok(Math.abs(expected - entry(v, offset + 1)) < 0.0001, 'rim height at ' + x + ',' + z);
    }
    assert.ok(edges.has([key(entry(v, j), entry(v, j + 2)), key(entry(v, j + 3), entry(v, j + 5))].sort().join('/')));
    rims++;
  }
  assert.equal(rims, 43);
});

test.each([
  [
    1,
    [
      [54.49, 207.57],
      [52.88, 212.01],
      [53.65, 214.23],
      [90.56, 214.2],
      [92.45, 214.21],
      [89.66, 212.81],
      // True upper lip above the lower room on navigation face 257.
      [89.72, 212.6],
      [198.62, 243.74],
    ],
    [
      [51.5, 210.5],
      [52.81, 210.74],
      [91.48, 214.76],
      [101.5, 234.5],
    ],
  ],
  [
    2,
    [
      [152.53, 93.16],
      [119.61, 112.19],
    ],
    [[38.0643, 180.4564]],
  ],
  [
    3,
    [
      [94.31, 179.12],
      [136.37, 144.12],
      // The existing metal hatch at ladder #332966 has visible support, but no path.
      [94.64, 121.74],
    ],
    [],
  ],
  [
    4,
    [
      [130.32, 114.47],
      [201.93, 156.16],
    ],
    [
      [192.63, 335.28],
      [204.6333, 349.2833],
      [216.6333, 317.2833],
    ],
  ],
] as const)('tier %i relief restores measured stone edges without bridging drops', (tier, ledges, holes) => {
  const backing = data('backing-' + tier);
  assert.ok(numbers(backing));
  const g = geometry(tier);
  const model = terrain(g.data, g.terrainMask, survey(tier), [], backing);
  const { ground } = navigation(model);
  const support: number[] = [];
  for (let i = 0; i < backing.length; i += 2)
    support.push(entry(backing, i) / 100, -0.065, entry(backing, i + 1) / 100);
  for (const [x, z] of ledges) {
    assert.ok(covers(support, x, z), 'missing measured ledge at ' + x + ',' + z);
    assert.equal(ground(x, z, 0, 0.35), null);
  }
  for (const [x, z] of holes) assert.ok(!covers(support, x, z), 'blocked opening at ' + x + ',' + z);
});

test('relief meets the lip of a level shaft without moving its recessed 3D backing', () => {
  const empty = { slopes: {}, clip: {}, tiles: [], deck: [], walls: [], caps: [], stairs: [] };
  const model = schematic([[5, 0, 0, 0, 100, 0, 0, 100]], [0], empty, [], [], [100, 0, 100, 100, 0, 100]);
  assert.equal(model.floorCount, 9);
  assert.equal(model.xyz[11], Math.fround(-0.065));
  assert.equal(model.diagram[5], 0);
  assert.equal(model.diagram[11], model.diagram[5]);
  assert.equal(model.diagram[17], model.diagram[8]);
});

test('measured floor overlaps the diagonal deck seam at the tier III top-view pick', () => {
  const backing = data('backing-3');
  assert.ok(numbers(backing));
  const support: number[] = [];
  for (let i = 0; i < backing.length; i += 2)
    support.push(entry(backing, i) / 100, -0.065, entry(backing, i + 1) / 100);
  // The old subpixel crack let WebGL miss this tile at (339,12) while WASM hit it.
  for (const dx of [-0.004, 0, 0.004])
    for (const dz of [-0.004, 0, 0.004]) assert.ok(covers(support, 138.6260066 + dx, 116.4451809 + dz));
});
