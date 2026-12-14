import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { terrain, schematic, raster } from '../web/src/surface.js';
import { navigation } from '../web/src/walk.js';

const read = (kind, tier) => JSON.parse(readFileSync(`web/data/v0.4/${kind}-${tier}.json`));
const pads = [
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
function below(rows, x, z) {
  let winding = 0;
  for (const ring of rows.find(([kind]) => kind === 2)[1]) {
    for (let j = 0, i = ring.length - 2; j < ring.length; i = j, j += 2) {
      const a = ring[i + 1],
        b = ring[j + 1],
        y = 100 * z;
      if (a > y !== b > y && 100 * x < ring[i] + ((ring[j] - ring[i]) * (y - a)) / (b - a))
        winding += b > a ? 1 : -1;
    }
  }

  return winding !== 0;
}

const ctx = {
  canvas: { width: 20, height: 20 },
  createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  putImageData() {},
};
for (const [layer, samples] of pads.entries()) {
  const tier = layer + 1;
  const geometry = read('geometry', tier);
  const { data, terrainMask, plans, outlines, serviceFaces = [] } = geometry;
  const survey = read('survey', tier);
  test('tier ' + tier + ' keeps service geometry out of the floor and the 3D minimap', () => {
    const full = terrain(data, terrainMask, survey);
    const relief = schematic(data, terrainMask, survey, [], [], []);
    assert.deepEqual(full.xyz.slice(0, full.floorCount), relief.xyz.slice(0, relief.floorCount));
    const nav = navigation(full);
    const pick = (ox, oy, h) =>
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
    assert.ok(serviceFaces.every((i) => data[i][0] < -160));

    // The rope room and tower have real floors below ordinary play space.
    if (tier === 1)
      for (const [x, z, h] of [
        [88, 218, -8.0753],
        [247, 198, -12.9149],
      ]) {
        assert.ok(below(plans[0], x, z));
        assert.ok(below(outlines, x, z));
        assert.ok(Math.abs(nav.ground(x, z, h, 0.4) - h) < 0.001);
        assert.ok(Math.abs(pick(x, z, h)[2] - h) < 0.001);
      }
  });
}
