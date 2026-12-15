import assert from 'node:assert/strict';
import { test } from 'vitest';
import { entry } from '#atlas/entry';
import { schematic, terrain } from '#atlas/surface';
import type { Surface } from '#atlas/surface';
import { geometry, survey } from '#tests/geometry-fixture';

function hasWallCap({ faces, xyz, wallStart, propStart }: Surface, x: number, z: number) {
  for (let i = wallStart; i < propStart; i += 4) {
    if (faces[i + 3] !== 3) continue;
    const a = entry(faces, i) * 3,
      b = entry(faces, i + 1) * 3,
      c = entry(faces, i + 2) * 3;
    const cross = (u: number, v: number) =>
      (entry(xyz, u) - x) * (entry(xyz, v + 1) - z) - (entry(xyz, u + 1) - z) * (entry(xyz, v) - x);
    const ab = cross(a, b),
      bc = cross(b, c),
      ca = cross(c, a);
    if ((ab > 0 && bc > 0 && ca > 0) || (ab < 0 && bc < 0 && ca < 0)) return true;
  }
  return false;
}

// Interior points shared by the 1.10 m and 2.25 m cuts through scene rocks.
// The first is the cave beside the cabinets on tier I.
for (const [tier, x, z] of [
  [1, 66.8, 201.46],
  [2, 253.84, 66.71],
  [3, 310.5, 164.62],
  [4, 143.56, 349.86],
] as const) {
  test('tier ' + tier + ' draws the rock section as a wall only in relief', () => {
    const { data, terrainMask } = geometry(tier);
    const section = survey(tier);
    const base = terrain(data, terrainMask, section);
    const relief = schematic(data, terrainMask, section, [], [], []);
    assert.ok(hasWallCap(relief, x, z), 'missing rock cap');
    assert.equal(hasWallCap(base, x, z), false);
    assert.equal(hasWallCap(relief.scene, x, z), false);
    assert.ok(section.outcrops);
    const { rings, caps } = section.outcrops;
    assert.ok(rings.every((ring) => ring.length >= 6 && ring.length % 2 === 0));
    const count = rings.reduce((n, ring) => n + ring.length / 2, 0);
    assert.equal(caps.length % 3, 0);
    assert.ok(caps.every((index) => Number.isInteger(index) && index >= 0 && index < count));
    assert.equal(relief.floorCount, base.floorCount);
    assert.deepEqual(relief.xyz.subarray(0, relief.floorCount), base.xyz.subarray(0, base.floorCount));
    if (tier === 1) {
      assert.equal(hasWallCap(relief, 70.72, 192.37), false, 'lower cave passage');
      assert.equal(hasWallCap(relief, 62.43, 206.86), false, 'egg mound');
      assert.equal(hasWallCap(relief, 51.8, 210.5), false, 'shaft');
    }
  });
}
