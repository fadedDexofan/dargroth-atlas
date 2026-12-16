import { colliderRoom } from '#atlas/scenery';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { entry } from '#atlas/entry';
import { data, geometry, numbers, survey, covers } from '#tests/geometry-fixture';
import { campRecesses, foundations, nestSurface, terrainBatches } from '#atlas/foundations';
import { schematic, terrain } from '#atlas/surface';
import { navigation } from '#atlas/walk';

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
      // The existing metal hatch at ladder #332977 has visible support, but no path.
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

test.each([
  [
    1,
    [
      [159.545, 202.812],
      [159.345, 206.29],
      [161.935, 212.555],
      [164.416, 212.17],
      [165.14, 212.82],
      [77.75, 240.4],
      [79.5, 239.2],
      [81.3, 240.4],
      [82.8, 240.8],
      [149.27, 228.32],
      [150.1, 228.4],
      [146.14, 228.66],
      [113, 220.03],
      [99.84, 214.16],
      [81.9, 252.66],
      [61.36, 252.51],
    ],
  ],
  [
    2,
    [
      [167.77, 65.71],
      [144.86, 113.04],
      [141.76, 88.01],
      [133.23, 181.23],
      [129.38, 112.36],
      [106.19, 119.03],
      [82.25, 170.14],
      [44, 166.28],
      [253.9, 207.29],
      [242.37, 231.82],
    ],
  ],
  [
    3,
    [
      [195.57, 142.08],
      [187.29, 116.84],
      [176.51, 149.74],
      [149.27, 95.11],
      [146.11, 171.15],
      [143.35, 173.6],
      [142.5, 165.66],
      [144, 162.19],
      [143.62, 167.85],
      [142.57, 166.63],
      [141.83, 120.36],
      [119.07, 84.87],
      [111.96, 101.51],
      [111.98, 118.29],
      [81.25, 172.32],
    ],
  ],
  [
    4,
    [
      [180.96, 88.11],
      [164.76, 110.05],
      [38.03, 306.17],
      [31.52, 312.82],
    ],
  ],
] as const)('tier %i grille rims meet the plan in relief only', (tier, edges) => {
  const g = geometry(tier),
    backing = data('backing-' + tier);
  assert.ok(numbers(backing));
  const relief = schematic(g.data, g.terrainMask, survey(tier), [], [], backing);
  const projected = (m: typeof relief.scene) => {
    const floor: number[] = [];
    for (let i = 0; i < m.wallStart; i += 4) {
      for (let j = 0; j < 3; j++) {
        const p = entry(m.faces, i + j) * 3;
        floor.push(entry(m.xyz, p), 0, entry(m.xyz, p + 1));
      }
    }
    return (x: number, z: number) => covers(floor, x, z);
  };
  const diagram = projected(relief),
    scene = projected(relief.scene);
  const { ground } = navigation(relief.scene);
  for (const [x, z] of edges) {
    assert.ok(diagram(x, z), 'missing grille edge ' + [x, z].join());
    assert.ok(!scene(x, z));
    assert.equal(ground(x, z, 0), null);
  }
  if (tier !== 1) return;
  // The grille still blocks movement. The item #214605 in the larder has a floor.
  assert.equal(ground(79.5, 242.5, 0), null);
  assert.notEqual(ground(83.51, 244.51, 0, 0.35), null);
  // Broken tiles #282585 and #287249 are just east of the second grille.
  for (const [x, z] of [
    [172.95, 220.05],
    [51.5, 210.5],
    [91.5, 214.5],
  ] as const)
    assert.ok(!diagram(x, z), 'closed an opening at ' + [x, z].join());
});
