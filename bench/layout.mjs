import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { layoutPoints } from '../web/src/interiors.js';

const label = process.argv[2] ? 'previous' : 'linear';
const root = resolve('web');
const reference = process.argv[2]
  ? pathToFileURL(resolve(process.argv[2], 'web/src/interiors.js')).href
  : '../tests/reference-layout.mjs';
const { layoutPoints: previous } = await import(reference);
const { poi } = JSON.parse(readFileSync(resolve(root, 'data/v0.4/places.json')));
const interiors = JSON.parse(readFileSync(resolve(root, 'data/v0.4/interiors.json')));
for (const [i, layer] of interiors.entries()) poi[i].push(...layer.items);
const all = [[], []];

function stats(values) {
  const sorted = values.slice().sort((a, b) => a - b);

  return {
    n: sorted.length,
    p50: sorted[Math.ceil(sorted.length * 0.5) - 1],
    p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
  };
}

const samples = [];
for (const [tier, points] of poi.entries()) {
  const rows = points.filter((row) => row[0] < 16).sort((a, b) => b[0] - a[0]);
  const density = (p) => rows.reduce((n, r) => n + (Math.abs(r[1] - p[1]) < 30 && Math.abs(r[2] - p[2]) < 24), 0);
  const [, cx, cz] = rows.map((row) => [density(row), ...row.slice(1, 3)]).sort((a, b) => b[0] - a[0])[0];
  const reserved = [
    [960, 540],
    [720, 720],
  ];
  for (const zoom of [4, 6, 12, 20]) {
    const x = 960 - zoom * cx,
      y = 540 - zoom * cz;
    const project = (u, v) => [x + zoom * u, y + zoom * v];
    const blocked = (u, v) => u > 1800 && v > 840;
    const view = {
      left: 1800,
      top: 840,
      x,
      y,
      cos: 1,
      sin: 0,
    };
    const run = () => layoutPoints(rows, project, 1920, 1080, reserved, zoom, [], view);
    const baseline = process.argv[2]
      ? () => previous(rows, project, 1920, 1080, reserved, zoom, [], view)
      : () => previous(rows, project, 1920, 1080, reserved, zoom, blocked);
    const expected = baseline();
    const actual = process.argv[2] ? run() : run().map((b) => ({ x: b.x, y: b.y, u: b.u, v: b.v, rows: b.rows }));
    assert.deepEqual(actual, expected, 'Placement mismatch tier ' + (tier + 1) + ' zoom ' + zoom);
    const times = [[], []];
    const workloads = [baseline, run];
    for (let i = 0; i < 30; i++) {
      for (const q of i % 2 ? [0, 1] : [1, 0]) {
        const start = performance.now();
        const bins = workloads[q]();
        const elapsed = performance.now() - start;
        assert.equal(bins.length, expected.length);
        if (i >= 5) {
          times[q].push(elapsed);
          all[q].push(elapsed);
        }
      }
    }

    samples.push({
      tier: tier + 1,
      zoom,
      count: actual.length,
      [label]: stats(times[0]),
      wasm: stats(times[1]),
    });
  }
}

console.log(JSON.stringify({ samples, [label]: stats(all[0]), wasm: stats(all[1]) }, null, 2));
