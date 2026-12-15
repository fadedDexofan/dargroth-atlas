import assert from 'node:assert/strict';
import type { Source } from '#atlas/floor';
import { entry } from '#atlas/entry';
import { geometry, survey as readSurvey, rasterContext } from '#tests/geometry-fixture';
import { test } from 'vitest';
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
  let winding = 0;
  const floor = rows.find(([kind]) => kind === 2);
  assert.ok(floor);
  for (const ring of floor[1]) {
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

    const omitted = new Set(serviceFaces);
    assert.equal(omitted.size, [158, 124, 182, 128][layer]);
    assert.equal(terrainMask.length, [8277, 12642, 7355, 7240][layer]);
    assert.ok(terrainMask.every((i) => !omitted.has(i) && data[i]));
    assert.ok(serviceFaces.every((i) => entry(entry(data, i), 0) < -160));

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
