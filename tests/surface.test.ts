import { createHash } from 'node:crypto';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { entry } from '#atlas/entry';
import {
  geometry,
  interiors as loadInteriors,
  pointTiers,
  rasterContext,
  survey as loadSurvey,
} from '#tests/geometry-fixture';
import collections from '../web/data/v0.4/collections.json' with { type: 'json' };
import type { Surface } from '#atlas/surface';
import { terrain, raster } from '#atlas/surface';

import { layoutPoints } from '#atlas/interiors';

const poi = pointTiers();
const interiors = loadInteriors();
const archive = new Set(collections.archiveRows.map(([key]) => key));

for (let n = 1; n <= 4; n++) {
  test('tier ' + n + ' has registered scene data, valid surfaces and journal links', () => {
    const geo = geometry(n),
      survey = loadSurvey(n);
    for (const [i, heights] of Object.entries(survey.slopes)) {
      const [average, , ...xy] = entry(geo.data, Number(i));
      assert.ok(average !== undefined);
      assert.equal(xy.length, 2 * heights.length);
      assert.ok(Math.abs(average - heights.reduce((a, b) => a + b, 0) / heights.length) <= 1);
    }

    for (const [rings, indices] of [
      [survey.tiles, survey.deck],
      [survey.walls, survey.caps],
    ] as const) {
      const count = rings.flat().length / 2;
      assert.ok(count > 0 && indices.length > 0 && indices.length % 3 === 0);
      assert.ok(indices.every((k) => Number.isInteger(k) && k >= 0 && k < count));
    }

    const tier = entry(poi, n - 1);
    for (const row of tier.filter((r) => r[7] === 'Note')) {
      const note = survey.notes[row[9]];
      assert.ok(note && archive.has(note));
    }

    const { props, items } = entry(interiors, n - 1);
    const existing = new Set(tier.map((row) => row[9]));
    assert.ok(items.length > 0 && props.length > 0);
    for (const row of items) {
      assert.equal(row[0], 15);
      assert.deepEqual(row.slice(5, 7), [0, 1]);
      assert.ok(row.slice(1, 4).every(Number.isFinite));
      assert.ok(!existing.has(row[9]));
      existing.add(row[9]);
    }

    assert.ok(props.every((row) => row.length === 9 && row.slice(4, 7).every((x) => typeof x === 'number' && x > 0)));
    const { xyz, faces, propStart } = terrain(geo.data, geo.terrainMask, survey, props);
    assert.ok(faces.length > propStart);
    assert.ok(xyz.every(Number.isFinite));
    assert.ok(faces.every((x, i) => (i % 4 === 3 ? x <= (i < propStart ? 4 : 16) : x < xyz.length / 3)));
  });
}

test('surface picking interpolates slopes, resolves overlapping floors and clips at Y', () => {
  const ctx = rasterContext(80, 80);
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
  const rows: [number, number, number, number][] = [
    [7, 60, 60, 0],
    [15, 61, 61, 0],
    [7, 150, 68, 0],
    [7, 180, 178, 0],
  ];
  const project = (x: number, y: number): [number, number] => [x, y];
  const blocked = (x: number, y: number) => x >= 160 && y >= 140;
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
  const ctx = rasterContext(128, 96);
  const xyz = new Float32Array([-20, -10, -2, 150, 80, 2, 150, 90, 2]);
  for (const order of [
    [0, 1, 2],
    [2, 1, 0],
  ]) {
    const model: Surface = {
      xyz,
      faces: new Uint32Array([...order, 0]),
      floorCount: xyz.length,
      wallStart: 4,
      propStart: 4,
      propVertex: xyz.length / 3,
      sections: [],
      frames: new Map(),
    };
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

test('rendering floors, walls, furniture and shadows keeps reference pixels and isolates tier memory', () => {
  // These RGBA digests come from the 0.19.1 CPU renderer on this synthetic scene.
  const ctx = rasterContext(96, 80);
  let pixels: Uint8ClampedArray | undefined;
  ctx.putImageData = (image: ImageData) => {
    pixels = image.data;
  };
  const floor = (h: number) =>
    terrain(
      [[h, 1, -400, -400, 400, -400, 400, 400, -400, 400]],
      [0],
      {
        slopes: {},
        clip: {},
        tiles: [],
        deck: [],
        walls: [[-67, -40, 140, -40, 140, 48, -67, 48]],
        caps: [0, 1, 2, 0, 2, 3],
        stairs: [],
      },
      [['bed', 170, -175, 0, 180, 130, 50, 0, 0]],
    );
  const a = floor(0),
    b = floor(-150);
  const view = {
    X: 48,
    Y: 40,
    cos: 0.8,
    sin: 0.6,
    tilt: 0.8,
    rise: 0.6,
    stretch: 1.5,
    ox: 0,
    oy: 0,
    scale: 12,
  };

  const render = (model: Surface, scale: number, cut: number, walls: boolean, reference: string) => {
    const pick = raster(ctx, model, { ...view, scale, detailScale: 12 }, cut, walls);
    assert.ok(pixels);
    assert.equal(createHash('sha256').update(pixels).digest('hex'), reference);

    return pick;
  };

  const full = '5038b504d62a6ab2108319958682fcafc8366f93dbd6e3b8c2cd01ddbb120981';
  render(a, 12, 10, true, full);
  const pick = render(a, 6, 10, true, '70ad648376fc1c1e5348971aa3be15a08a5b148a43f7055c376f82a6a73dde27');
  const atCenter = pick(48, 40);
  const lower = render(b, 12, 10, false, 'e0f440494068d1461a84a776d9a9102b3026fd862de4dcac6d5e74190b463d51');
  assert.equal(lower(48, 40)?.[2], -1.5);
  assert.deepEqual(pick(48, 40), atCenter);
  render(a, 12, 0.6, true, 'f8e44e9b6212a1798606e322611b2a371c33e6bf29a9837d52ed5e227b8f6c24');
  render(a, 12, 10, true, full);
});
