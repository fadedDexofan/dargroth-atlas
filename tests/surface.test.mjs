import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { terrain, raster } from '../docs/src/surface.js';

const read = (name) =>
  JSON.parse(readFileSync(new URL('../docs/data/v0.4/' + name + '.json', import.meta.url)));
const places = read('places');
const archive = new Set(read('collections').archiveRows.map(([key]) => key));

for (let n = 1; n <= 4; n++) {
  test('tier ' + n + ' has registered scene data, valid surfaces and journal links', () => {
    const geo = read('geometry-' + n),
      survey = read('survey-' + n);
    for (const [i, heights] of Object.entries(survey.slopes)) {
      const [average, , ...xy] = geo.data[i];
      assert.equal(xy.length, 2 * heights.length);
      assert.ok(Math.abs(average - heights.reduce((a, b) => a + b, 0) / heights.length) <= 1);
    }
    for (const [rings, indices] of [
      [survey.tiles, survey.deck],
      [survey.walls, survey.caps],
    ]) {
      const count = rings.flat().length / 2;
      assert.ok(count > 0 && indices.length > 0 && indices.length % 3 === 0);
      assert.ok(indices.every((k) => Number.isInteger(k) && k >= 0 && k < count));
    }
    for (const row of places.poi[n - 1].filter((r) => r[7] === 'Note')) {
      assert.ok(archive.has(survey.notes[row[9]]));
    }
    const { xyz, faces } = terrain(geo.data, geo.terrainMask, survey);
    assert.ok(xyz.every(Number.isFinite));
    assert.ok(faces.every((x, i) => (i % 4 === 3 ? x <= 4 : x < xyz.length / 3)));
  });
}

test('surface picking interpolates slopes, resolves overlapping floors and clips at Y', () => {
  const ctx = {
    canvas: { width: 80, height: 80 },
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData() {},
  };
  const model = terrain(
    [
      [0, 1, 0, 0, 500, 0, 0, 500],
      [-200, 1, 0, 0, 500, 0, 0, 500],
    ],
    [1, 0],
    { slopes: { 0: [0, 500, 0] }, clip: {}, tiles: [], deck: [], walls: [], caps: [], stairs: [] },
  );
  const view = {
    X: 0,
    Y: 0,
    scale: 10,
    cos: 1,
    sin: 0,
    tilt: 1,
    rise: 0,
    stretch: 2,
    ox: 0,
    oy: 0,
  };
  const pick = raster(ctx, model, view, 2, true);
  assert.deepEqual(pick(10, 10), [1, 1, 1]);
  assert.deepEqual(pick(30, 10), [3, 1, -2]);
  assert.equal(pick(70, 70), null);
  assert.equal(pick(90, 0), null);
  assert.equal(raster(ctx, model, view, -3, false)(10, 10), null);
});
