import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { terrain, raster } from '../docs/src/surface.js';

const read = (name) =>
  JSON.parse(readFileSync(new URL('../docs/data/v0.4/' + name + '.json', import.meta.url)));
import { layoutPoints } from '../docs/src/interiors.js';

const places = read('places');
const interiors = read('interiors');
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

    const { props, items } = interiors[n - 1];
    const existing = new Set(places.poi[n - 1].map((row) => row[9]));
    assert.ok(items.length > 0 && props.length > 0);
    for (const row of items) {
      assert.equal(row[0], 15);
      assert.deepEqual(row.slice(5, 7), [0, 1]);
      assert.ok(row.slice(1, 4).every(Number.isFinite));
      assert.ok(!existing.has(row[9]));
      existing.add(row[9]);
    }

    assert.ok(props.every((row) => row.length === 9 && row.slice(4, 7).every((x) => x > 0)));
    const { xyz, faces, propStart } = terrain(geo.data, geo.terrainMask, survey, props);
    assert.ok(faces.length > propStart);
    assert.ok(xyz.every(Number.isFinite));
    assert.ok(
      faces.every((x, i) => (i % 4 === 3 ? x <= (i < propStart ? 4 : 16) : x < xyz.length / 3)),
    );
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

test('nearby markers remain selectable and leave room for the route and controls', () => {
  const rows = [
    [7, 60, 60],
    [15, 61, 61],
    [7, 150, 68],
    [7, 180, 178],
  ];
  const project = (x, y) => [x, y];
  const blocked = (x, y) => x >= 160 && y >= 140;
  const bins = layoutPoints(rows, project, 220, 220, [[60, 31]], 18, [[160, Infinity, 140, Infinity]]);
  assert.equal(bins.length, 3);
  assert.deepEqual(
    bins.flatMap((b) => b.rows),
    rows,
  );
  for (const { u, v, x, y } of bins) {
    assert.ok(Math.hypot(u - 60, v - 31) >= 30);
    assert.ok(!blocked(u, v));
    assert.ok(Math.hypot(u - x, v - y) > 12);
  }
});

test('diagonal scanlines keep both windings, clipped edges and picking at preview density', () => {
  const ctx = {
    canvas: { width: 128, height: 96 },
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData() {},
  };
  const xyz = new Float32Array([-20, -10, -2, 150, 80, 2, 150, 90, 2]);
  for (const order of [
    [0, 1, 2],
    [2, 1, 0],
  ]) {
    const model = { xyz, faces: new Uint32Array([...order, 0]), wallStart: 4, propStart: 4 };
    for (const scale of [1, 0.5, 1]) {
      const pick = raster(
        ctx,
        model,
        {
          X: 0,
          Y: 0,
          cos: 1,
          sin: 0,
          tilt: 1,
          rise: 0,
          stretch: 1,
          ox: 0,
          oy: 0,
          scale,
          detailScale: 1,
        },
        0.5,
        true,
      );
      for (let x = 0; x < 125; x += 2) {
        const f = (x + 20) / 170;
        for (let y = 0; y < 84; y += 2) {
          const inside = y >= -10 + 90 * f - 1e-5 && y <= -10 + 100 * f + 1e-5 && -2 + 4 * f <= 0.5;
          const p = pick(x * scale, y * scale);
          assert.equal(!!p, inside);
          if (p) assert.ok(Math.abs(p[2] - (-2 + 4 * f)) < 1e-5);
        }
      }
    }
  }
});
