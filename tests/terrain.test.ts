import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { rooms, worldRoom } from '#atlas/rooms';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { entry } from '#atlas/entry';
import { geometry, survey, worldManifest, covers, faceHeight } from '#tests/geometry-fixture';
import { terrain } from '#atlas/surface';
import { navigation } from '#atlas/walk';

function readPack(tier: number) {
  const paths: number[] = [],
    rocks: number[][] = [];
  let batches = 0;
  const payload = gunzipSync(readFileSync(new URL('../web/data/v0.4/terrain-' + tier + '.bin', import.meta.url)));
  rooms(Uint8Array.from(payload).buffer, tier, (xyz, indices, kind) => {
    batches++;
    assert.ok(xyz.every(Number.isFinite));
    const points = kind === 1 ? [] : paths;
    if (kind === 1) rocks.push(points);
    else assert.equal(kind, 2);
    for (const p of indices) {
      assert.ok(p * 3 + 2 < xyz.length);
      if (kind === 2) {
        const h = entry(xyz, 3 * p + 1) + 0.145;
        assert.ok(h >= (tier === 2 ? -0.63001 : -0.40001) && h <= (tier === 2 ? 0.47001 : 0.42001));
      }
      points.push(entry(xyz, 3 * p), entry(xyz, 3 * p + 1), entry(xyz, 3 * p + 2));
    }
  });
  assert.ok(batches > 0 && batches <= 50);
  return { paths, rocks, batches };
}

function walkable(tier: number) {
  const g = geometry(tier);
  return navigation(terrain(g.data, g.terrainMask, survey(tier)));
}

test.each([
  [1, 206.1667, 181.3, 101.5, 234.5],
  [2, 163.1967, 204.5733, 38.0643, 180.4564],
  [3, 298.5267, 222.85, 94.64, 121.74],
  [4, 36.4933, 301.29, 192.63, 335.28],
] as const)(
  'tier %i terrain pack covers its missing path and leaves the opening clear',
  (tier, x, z, shaftX, shaftZ) => {
    // The visual fallback follows the original path, not the optional Walk
    // corrections at the foot of a rope or the lip of a broken slab.
    const g = geometry(tier);
    const { xyz, faces, floorCount } = terrain(g.data, g.terrainMask, survey(tier));
    const nav = navigation({ xyz, faces, floorCount });
    const { paths: v, rocks, batches } = readPack(tier);
    let floorFaces = 0;
    // Check the original gradient even after splitting a triangle around
    // an existing mesh. All three interior samples must match within 1 mm.
    for (let i = 0; i < v.length; i += 9) {
      // The vertical seam has no floor area. Its profile is checked against
      // both the sloping terrain and the native tile in the test below.
      if (tier === 4 && [0, 3, 6].every((j) => entry(v, i + j) === tileX)) continue;
      floorFaces++;
      for (const j of [0, 3, 6]) {
        const sample = (axis: number) =>
          (entry(v, i + axis) + entry(v, i + axis + 3) + entry(v, i + axis + 6) + entry(v, i + j + axis)) / 4;
        const h = sample(1) + 0.145;
        assert.notEqual(nav.ground(sample(0), sample(2), h, 0.001), null, 'outside masked nav at ' + i);
      }
    }

    const rock = rocks.flat();
    assert.ok(covers(rock, x, z));
    assert.equal(covers(rock, shaftX, shaftZ), false);
    assert.equal(covers(v, shaftX, shaftZ), false);
    assert.deepEqual(
      [batches, rock.length / 9, v.length / 9],
      entry(
        [
          [30, 60252, 963],
          [35, 100100, 839],
          [30, 69614, 945],
          [39, 62540, 2407],
        ],
        tier - 1,
      ),
    );
    assert.equal(v.length / 9 - floorFaces, tier === 4 ? 30 : 0);
    // Survey heights in metres, recovered directly from the source samples
    // and masks. Keep the recesses beneath props and all open shafts.
    for (const [px, pz, expected] of entry(samples, tier - 1)) {
      const h = faceHeight(rock, px, pz);
      assert.ok(h !== null && Math.abs(h - expected) < 0.0001, 'terrain at ' + [tier, px, pz] + ': ' + h);
      assert.equal(covers(v, px, pz), false, 'second floor at ' + [px, pz]);
    }
    for (const [px, pz] of entry(openings, tier - 1)) {
      assert.equal(covers(rock, px, pz), false);
      assert.equal(covers(v, px, pz), false);
    }
    if (tier === 4) {
      // Rope 302807 lands at SpawnPoint 301056, not the nearby portal.
      // Check both its recorded centre and a 15 cm footprint across the slope.
      const [cx, cz] = [147.1018, 348.8363] as const;
      assert.ok(covers(rock, cx, cz), 'open floor under the rope landing');
      for (let j = 0; j < 16; j++) {
        const x = cx + 0.15 * Math.cos((j * Math.PI) / 8),
          z = cz + 0.15 * Math.sin((j * Math.PI) / 8);
        assert.notEqual(nav.ground(x, z, 0.12, 0.05), null);
        assert.ok(covers(rock, x, z), 'gap at the rim of the rope landing');
      }
    }
  },
);
const samples = [
  // I · Secret passage and egg clusters
  [
    [206.1667, 181.3, -0.01072],
    [162.375, 251.375, 0.658993],
    [158.255, 251.099, 0.783413],
    [160.839, 251.896, 0.837078],
    [161.978, 252.694, 0.784987],
    [162.401, 251.192, 0.640301],
    [163.629, 249.659, 0.340179],
    [165.522, 251.55, 0.102509],
    [166.419, 251.746, 0.004416],
    [166.875, 250.875, 0.013069],
    [165.625, 251.875, 0.098273],
    [165.875, 251.875, 0.061474],
    [166.125, 251.875, 0.032644],
    [165.625, 252.125, 0.108352],
    [167.625, 252.125, -0.039728],
    [63.875, 202.875, -0.243351],
    [63.63, 202.869, -0.238376],
    [64.425, 203.255, -0.186537],
    [64.875, 201.625, -0.244172],
    [63.9, 209.1, -0.249504],
    [64.375, 209.875, -0.249504],
    [64.125, 208.125, -0.233096],
    [64.875, 207.625, -0.249504],
    [62.826, 202.498, -0.18229],
    [64.441, 200.762, -0.221823],
    [65.15, 202.865, -0.246277],
    [166.484375, 252.4453125, 0.050867],
    [166.583984375, 252.4755859375, 0.047124],
    [167.1953125, 252.1826171875, -0.044411],
    [167.21484375, 252.1630859375, -0.04778],
    [168.7724609375, 251.7841796875, -0.020282],
    [168.765625, 251.8115234375, -0.019194],
    [162.650390625, 250.5810546875, 0.587974],
    [163.0498046875, 250.638671875, 0.522178],
    [162.427734375, 251.1904296875, 0.633679],
    [162.6552734375, 251.0283203125, 0.592026],
    [161.541015625, 250.7763671875, 0.705964],
    [161.486328125, 250.68359375, 0.700124],
  ],
  // II · Lair and path into the chamber
  [
    [163.1967, 204.5733, -0.009789],
    [127.18, 81.99, -0.039147],
    [126.37, 81.25, -0.011254],
    [127.92, 81.02, 0.00193],
    [125.9, 82.77, -0.09415],
    [126.06, 79.5, 0.00193],
    [125.55, 83, 0.098616],
    [127.84, 84.21, 0.098616],
    [124.95, 81.43, 0.110755],
    [125.6, 81.13, -0.087188],
    [128.85, 83.2, 0.156349],
    [128.55, 84.4, 0.137681],
    [127.55, 85.62, 0.117054],
    [108.65, 224.65, -0.100615],
    [138.75, 213.65, 0.00193],
    [54.05, 74.95, 0.00193],
  ],
  // III · Cabinet recess and spider cave
  [
    [298.5267, 222.85, -0.020021],
    [115.359, 130.065, -0.364119],
    [115.625, 130.125, -0.489523],
    [119.6, 130.6, -0.252006],
    [117.25, 131.05, -0.358924],
    [115.9446, 128.4628, 0.092554],
    [116.812, 131.8517, -0.356182],
    [117.03, 132.0056, -0.286504],
    [117.03, 132.159375, -0.2767],
    [117.25, 131.05, -0.358924],
    [115.95, 128.05, 0.275134],
    [117.03, 132.45, -0.281537],
    [114.58, 130.33, -0.002626],
    [115.82232, 130.1287, -0.562551],
    [117.25, 131.05, -0.358924],
    [118.9, 130.3, -0.454755],
    [119.8, 128.9, -0.354965],
    [186.84, 186.33, 0.0],
    [170.19, 82.19, -0.099615],
    [187.125, 89.375, -0.447988],
    [186.133, 89.033, -0.488325],
    [185.808, 88.239, -0.584188],
    [187.81, 87.403, -0.495439],
    [188.16, 88.92, -0.405643],
    [184.5, 87.48, -0.870789],
    [188.083, 87.403, -0.469844],
    [188.317, 87.403, -0.434294],
    [185.983, 90.123, -0.6347],
    [186.1, 90.787, -0.723931],
    [183.38, 86.27, -0.74423],
    [188, 85.5, -0.953107],
    [187.4, 85.8, -0.904472],
    [184.25, 90.25, -0.474839],
    [181.65, 87.3, -0.312176],
  ],
  // IV · Rocks under the bends and by the gate
  [
    [36.4933, 301.29, -0.040225],
    [143.125, 311.625, -0.299823],
    [143.375, 302.875, -0.299823],
    [145.38, 307.24, -0.299823],
    [148.375, 308.125, -0.296964],
    [145.125, 310.125, -0.299823],
    [148.125, 306.875, -0.257772],
    [147.875, 310.625, -0.299823],
    [159.625, 214.125, -0.670124],
    [197.875, 116.625, -0.099615],
    [209.125, 118.875, -0.101885],
  ],
] as const;
const openings = [
  [
    [176.625, 256.875],
    [76.275, 194.96],
    [78.395, 193.803],
    [75.939, 196.224],
  ],
  [[38.0643, 180.4564]],
  [
    [171.44, 88.03],
    [179.35052, 93.81614],
  ],
  [
    [158.125, 305.375],
    [162.14114, 211.74426],
    [203.54739, 119.16614],
    [205.10989, 117.99426],
    [69.4, 153.95],
    [69.7, 156.3],
    [66.99, 156.3],
  ],
] as const;

test('tier IV follows the blocked gate and stops at the stair walls', () => {
  const nav = walkable(4);
  const { paths: v } = readPack(4);
  // No projected path behind the west walls or under the upper flights.
  assert.equal(covers(v, 208.375, 288.625), false);
  assert.equal(covers(v, 208.875, 366.375), false);
  assert.equal(covers(v, 212.63, 279.6), false);
  assert.equal(covers(v, 212.63, 375), false);
  // AREA_Exit, west of the blocked gate. Respect the navigation cutout
  // and stop at the edge of Floor_002ATLCells rather than covering it.
  for (const [px, pz] of [
    [68.5, 153.04],
    [68.65, 154.16],
    [68.86, 154.98],
    [68.87, 157.52],
    [68.25, 156.03],
    [67.62, 159.83],
    [68.86, 152.74],
  ] as const) {
    assert.notEqual(nav.ground(px, pz, 0, 0.4), null);
    assert.ok(covers(v, px, pz), 'missing exit slope at ' + [px, pz].join());
  }
  assert.equal(nav.ground(69.4, 153.95, 0, 0.4), null);
  assert.equal(covers(v, 69.4, 153.95), false);
  assert.equal(covers(v, 69.7, 156.3), false);
  assert.equal(covers(v, 66.99, 156.3), false);
  assert.equal(covers(v, 197.875, 116.625), false);
  assert.equal(covers(v, 209.125, 118.875), false);
  assert.equal(covers(v, 158.125, 305.375), false);
});

const tileX = 69.6337890625;
const tileY = -0.0498046875;
const firstZ = 150.283203125;

test('the three floor tiles at the blocked descent meet the sloping terrain from either side', () => {
  const root = new URL('../web/data/v0.4/world/', import.meta.url);
  const { tiers } = worldManifest(root);
  const starts: number[] = [];
  for (const [key, x, z] of entry(tiers, 3)) {
    if (x !== 64 || (z !== 144 && z !== 160)) continue;
    const tile = gunzipSync(readFileSync(new URL(key + '.bin', root)));
    worldRoom(Uint8Array.from(tile).buffer, 4, (xyz, indices, kind, { surface, count, lod }) => {
      if (surface !== 319 || kind !== 2) return;
      for (const range of [indices.subarray(0, count), lod ? indices.subarray(count) : indices])
        for (let i = 0; i < range.length; i += 3) {
          const ends = [0, 1, 2]
            .map((j) => entry(range, i + j) * 3)
            .filter((j) => entry(xyz, j) === tileX && entry(xyz, j + 1) === tileY)
            .map((j) => entry(xyz, j + 2));
          if (ends.length === 2 && Math.max(...ends) - Math.min(...ends) === 4) starts.push(Math.min(...ends));
        }
    });
  }
  // Both detailed and distant ATW1 draw ranges must have all three edges.
  for (const z of [firstZ, firstZ + 4, firstZ + 8]) assert.equal(starts.filter((n) => n === z).length, 2);
  const payload = gunzipSync(readFileSync(new URL('../terrain-4.bin', root)));
  const seam: number[] = [];
  const slopes: { y: number; z: number }[][] = [];
  rooms(Uint8Array.from(payload).buffer, 4, (xyz, indices) => {
    for (let i = 0; i < indices.length; i += 3) {
      const ends = [0, 1, 2]
        .map((j) => entry(indices, i + j) * 3)
        .filter((j) => entry(xyz, j) === tileX)
        .map((j) => ({ y: entry(xyz, j + 1), z: entry(xyz, j + 2) }));
      if (ends.length === 3) for (const { y, z } of ends) seam.push(y, 0, z);
      if (ends.length === 2) slopes.push(ends.sort((a, b) => a.z - b.z));
    }
  });
  assert.equal(seam.length / 9, 30, 'open seam on tier IV');
  assert.equal(slopes.length, 15);
  // Every section of wall follows one existing slope. It stops exactly
  // at the tile height, even when the slope crosses the tile midway.
  let area = 0;
  for (let i = 0; i < seam.length; i += 9) {
    const ys = [0, 3, 6].map((j) => entry(seam, i + j));
    const zs = [2, 5, 8].map((j) => entry(seam, i + j));
    const dy = (j: number) => entry(ys, j) - entry(ys, 0);
    const dz = (j: number) => entry(zs, j) - entry(zs, 0);
    area += Math.abs(dy(1) * dz(2) - dy(2) * dz(1)) / 2;
    assert.ok(ys.includes(tileY) && (Math.max(...ys) === tileY || Math.min(...ys) === tileY));
    assert.ok(Math.min(...zs) >= firstZ && Math.max(...zs) <= firstZ + 12);
    assert.ok(
      slopes.some((edge) => {
        const a = entry(edge, 0),
          b = entry(edge, 1);
        return (
          Math.min(...zs) >= a.z &&
          Math.max(...zs) <= b.z &&
          ys.every(
            (y, j) => y === tileY || Math.abs(y - a.y - ((entry(zs, j) - a.z) * (b.y - a.y)) / (b.z - a.z)) < 1e-6,
          )
        );
      }),
    );
  }
  // Integral of the height difference along the 15 shared edges.
  // Allow for float32 rounding where the two levels cross.
  assert.ok(Math.abs(area - 0.4839018883) < 1e-5);
  for (const edge of slopes) {
    const a = entry(edge, 0),
      b = entry(edge, 1);
    for (const t of [0.1, 0.5, 0.9]) {
      const z = a.z + t * (b.z - a.z),
        y = a.y + t * (b.y - a.y);
      if (Math.abs(y - tileY) < 1e-4) continue;
      for (const h of [0.1, 0.5, 0.9]) assert.ok(covers(seam, tileY + h * (y - tileY), z), 'open seam at ' + z);
    }
  }
  assert.equal(covers(seam, -0.1, 153.95), false);
});

test('tier II Walk follows the west cave slope without changing its footprint', () => {
  const geo = geometry(2);
  const scan = survey(2);
  const face = 1896;
  const [, , ...outline] = entry(geo.data, face);
  const heights = scan.slopes[face];
  assert.ok(heights && heights.length === outline.length / 2);
  const boundary = heights.map((h, i) => [entry(outline, i * 2) / 100, h / 100, entry(outline, i * 2 + 1) / 100]);
  const stockFace = boundary.slice(2).flatMap((end, i) => [...entry(boundary, 0), ...entry(boundary, i + 1), ...end]);

  const nav = walkable(2);
  const rocks = readPack(2).rocks.flat();
  const x = 99.125,
    z = 224.625;
  const rock = faceHeight(rocks, x, z);
  const floor = nav.ground(x, z, -0.3);
  assert.ok(rock !== null && Math.abs(rock + 0.206288) < 0.0001);
  assert.ok(floor !== null && Math.abs(floor - rock) < 0.065, 'the Walk floor is at ' + floor);

  for (const [i, [px, y, pz]] of boundary.entries()) {
    assert.ok(px !== undefined && y !== undefined && pz !== undefined);
    const [qx, qy, qz] = entry(boundary, (i + 1) % boundary.length);
    assert.ok(qx !== undefined && qy !== undefined && qz !== undefined);
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const h = y + (qy - y) * t;
      assert.notEqual(nav.ground(px + (qx - px) * t, pz + (qz - pz) * t, h, 0.0001), null, 'a boundary moved');
    }
  }

  // Cross the joins into adjacent faces in both directions. The short
  // north edge between those faces must not turn into Walk floor.
  const route = [
    [98.8, 223.3],
    [99.2, 224.7],
    [123.1, 226.1],
    [126.5, 225.9],
  ] as const;
  for (const [[startX, startZ], ...rest] of [route, [...route].reverse()] as const) {
    const h = nav.ground(startX, startZ, -0.3, 0.65);
    assert.ok(h !== null);
    let p: Parameters<typeof nav.advance>[0] = [startX, h, startZ];
    for (const [endX, endZ] of rest) {
      p = nav.advance(p, endX - p[0], endZ - p[2]);
      assert.ok(Math.hypot(p[0] - endX, p[2] - endZ) < 0.01, 'Walk stops on the cave slope at ' + p.join());
    }
  }
  assert.equal(nav.ground(103.965, 221.07, -0.05, 0.34), null, 'Walk crosses the adjacent drop');

  // Use the published rock mesh as the reference over the entire face,
  // not only the reported coordinate. Retain every triangle that can hit
  // the scan in faceHeight, including its barycentric tolerance at edges.
  const [minX, maxX, minZ, maxZ] = [96.75, 126.6, 221.25, 226.47];
  const scanRocks: number[] = [];
  for (let i = 0; i < rocks.length; i += 9) {
    const x = [entry(rocks, i), entry(rocks, i + 3), entry(rocks, i + 6)];
    const z = [entry(rocks, i + 2), entry(rocks, i + 5), entry(rocks, i + 8)];
    const left = Math.min(...x),
      right = Math.max(...x),
      top = Math.min(...z),
      bottom = Math.max(...z);
    const padX = (right - left) * 2e-6,
      padZ = (bottom - top) * 2e-6;
    if (right + padX >= minX && left - padX <= maxX && bottom + padZ >= minZ && top - padZ <= maxZ) {
      scanRocks.push(...rocks.slice(i, i + 9));
    }
  }
  let count = 0,
    before = 0,
    after = 0;
  for (let px = minX; px < maxX; px += 0.5) {
    for (let pz = minZ; pz < maxZ; pz += 0.5) {
      const stock = faceHeight(stockFace, px, pz);
      if (stock === null) continue;
      const h = nav.ground(px, pz, stock, 0.65);
      assert.ok(h !== null, 'gap inside the cave slope');
      const r = faceHeight(scanRocks, px, pz);
      if (r === null) continue;
      count++;
      before += Math.abs(r - stock);
      after += Math.abs(r - h);
    }
  }
  assert.ok(count >= 100 && after < 0.5 * before, 'mean rock error: ' + [before / count, after / count]);
});

test('tier II west cave Walk profile does not introduce a submerged floor', () => {
  // Independent dense-audit coordinate: the old floor is above the
  // depth cap here, but the plausible grid-only remesh was below it.
  const x = 97.7977,
    z = 226.0722;
  const profile = survey(2).walk?.[1896];
  assert.ok(profile, 'expected the generated west cave Walk profile');
  const rock = faceHeight(readPack(2).rocks.flat(), x, z);
  const xyz = profile.map((_, i) => Math.fround(entry(profile, i + (i % 3 === 1 ? 1 : i % 3 === 2 ? -1 : 0)) / 100));
  const floor = faceHeight(xyz, x, z);
  assert.ok(rock !== null && floor !== null && rock - floor <= 0.11, 'submerged Walk floor: ' + [rock, floor]);
});

test.each([
  [1438, 70.875, 168.125, 0.16],
  [1623, 73.125, 169.625, 0.13],
] as const)('tier II Walk face %i follows independently measured rock instead of the stock fan', (_, x, z, limit) => {
  const rock = faceHeight(readPack(2).rocks.flat(), x, z);
  assert.ok(rock !== null, 'expected a measured rock surface');
  const floor = walkable(2).ground(x, z, rock);
  assert.ok(floor !== null && Math.abs(floor - rock) < limit, 'the Walk floor is at ' + floor + ', rock ' + rock);
});
