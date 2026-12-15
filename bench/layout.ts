import { entry } from '#atlas/entry';
import { resolve } from 'node:path';
import { pairOrder, interiors, places } from '#tests/geometry-fixture';
import type { Pixel } from '#atlas/comparison';
import type { Row } from '#atlas/map-layers';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { layoutPoints } from '#atlas/interiors';

const root = resolve('web');
assert(process.argv[2], 'Pass the release checkout as the first argument');
const release = resolve(process.argv[2], 'web');
assert.notEqual(release, root);
const module: unknown = await import(pathToFileURL(resolve(release, 'src/interiors.js')).href);
function layout(value: unknown): value is { layoutPoints: typeof layoutPoints } {
  return !!value && typeof value === 'object' && 'layoutPoints' in value && typeof value.layoutPoints === 'function';
}
assert.ok(layout(module));
const previous = module.layoutPoints;
const { poi } = places();
for (const [i, layer] of interiors().entries()) entry(poi, i).push(...layer.items);
const all: [number[], number[]] = [[], []];

function stats(values: number[]) {
  const sorted = values.slice().sort((a, b) => a - b);

  return {
    n: sorted.length,
    p50: entry(sorted, Math.ceil(sorted.length * 0.5) - 1),
    p95: entry(sorted, Math.ceil(sorted.length * 0.95) - 1),
  };
}

const samples = [];
for (const [tier, points] of poi.entries()) {
  const rows = points.filter((row) => row[0] < 16).sort((a, b) => b[0] - a[0]);
  const density = (p: Row) =>
    rows.reduce((n, r) => n + Number(Math.abs(r[1] - p[1]) < 30 && Math.abs(r[2] - p[2]) < 24), 0);
  const ranked = rows.map((row) => ({ row, count: density(row) })).sort((a, b) => b.count - a.count);
  const [, cx, cz] = entry(ranked, 0).row;
  const reserved: Pixel[] = [
    [960, 540],
    [720, 720],
  ];
  for (const zoom of [4, 6, 12, 20]) {
    const x = 960 - zoom * cx,
      y = 540 - zoom * cz;
    const project = (u: number, v: number): Pixel => [x + zoom * u, y + zoom * v];
    const view = {
      left: 1800,
      top: 840,
      x,
      y,
      cos: 1,
      sin: 0,
    };
    const run = () => layoutPoints(rows, project, 1920, 1080, reserved, zoom, [], view);
    const baseline = () => previous(rows, project, 1920, 1080, reserved, zoom, [], view);
    const expected = baseline();
    const actual = run();
    assert.deepEqual(actual, expected, 'Placement mismatch tier ' + (tier + 1) + ' zoom ' + zoom);
    const times: [number[], number[]] = [[], []];
    const workloads = [baseline, run] as const;
    for (let i = 0; i < 30; i++) {
      for (const q of pairOrder(i)) {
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
      release: stats(times[0]),
      candidate: stats(times[1]),
    });
  }
}

console.log(JSON.stringify({ samples, release: stats(all[0]), candidate: stats(all[1]) }, null, 2));
