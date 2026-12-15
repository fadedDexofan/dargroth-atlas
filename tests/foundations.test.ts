import { test } from 'vitest';
import assert from 'node:assert/strict';
import { entry } from '#atlas/entry';
import { data, geometry, numbers, survey } from '#tests/geometry-fixture';
import { foundations, nestSurface } from '#atlas/foundations';
import { terrain } from '#atlas/surface';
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
