import { entry } from '#atlas/entry';
import { pairOrder, places } from '#tests/geometry-fixture';
import { scenes, lights, poi, loot } from '#tests/marker-fixture';
import type { Pixel } from '#atlas/comparison';
import { layoutScene } from '#atlas/interiors';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { lightPoint } from '#atlas/map-layers';

// Compare marker CPU time on the same catalog and verify the full layout before timing.
// Run from the candidate tree with a baseline checkout as the first argument.
assert.ok(process.argv[2], 'Pass a release checkout');
const previous: unknown = await import(pathToFileURL(process.argv[2] + '/web/src/interiors.js').href);
function scene(value: unknown): value is { layoutScene: typeof layoutScene } {
  return !!value && typeof value === 'object' && 'layoutScene' in value && typeof value.layoutScene === 'function';
}
assert.ok(scene(previous));
assert.notEqual(previous.layoutScene, layoutScene);
const timer = () => performance.now() * 1000;
const stats = (times: number[]) => {
  times.sort((a, b) => a - b);
  return [
    times.length,
    ...[0.5, 0.95, 0.99].map((p) => Math.round(entry(times, Math.ceil(times.length * p) - 1))),
    Math.round(times.reduce((sum, t) => sum + t, 0)),
  ];
};
const { routes } = places();
for (const [w, h] of [
  [390, 650],
  [1280, 650],
] as const) {
  const times: [number[], number[]] = [[], []];
  for (let tier = 0; tier < 4; tier++) {
    const route = entry(routes, tier);
    const rows = [
      ...entry(poi, tier),
      ...entry(loot, tier).items,
      ...entry(scenes, tier).points,
      ...entry(lights, tier).map((r) => lightPoint(r, (x) => x)),
    ].sort((a, b) => b[0] - a[0]);
    const controls = [
      [-8, 245, 0, 76],
      [w - 78, w, 0, 240],
      [0, 160, h - 52, h],
    ];
    for (let round = -2; round < 18; round++) {
      for (let i = 0; i < 36; i++) {
        const [ox, oy] = entry(route, i % route.length);
        const yaw = 0.7 * i,
          pitch = 0.22 + (i % 7) * 0.14,
          scale = entry([2, 5, 8, 12, 20, 45], i % 6);
        const cos = Math.cos(yaw),
          sin = Math.sin(yaw),
          tilt = Math.sin(pitch),
          rise = Math.cos(pitch);
        const project = (u: number, v: number, y = 0): Pixel => [
          w / 2 + scale * ((u - ox) * cos - (v - oy) * sin),
          h / 2 + scale * (((u - ox) * sin + (v - oy) * cos) * tilt - y * 1.5 * rise),
        ];
        const reserved = route.map(([u, v]) => project(u, v)).filter(([x, y]) => x >= 0 && x <= w && y >= 0 && y <= h);
        const args: Parameters<typeof layoutScene> = [rows, project, w, h, reserved, scale, controls];
        if (round === -2) assert.deepEqual(layoutScene(...args), previous.layoutScene(...args));
        const counts = [];
        const fns: [typeof layoutScene, typeof layoutScene] = [previous.layoutScene, layoutScene];
        for (const q of pairOrder(i + round)) {
          const start = timer();
          const bins = fns[q](...args);
          const dt = timer() - start;
          if (round >= 0) times[q].push(dt);
          counts[q] = bins.length;
        }
        assert.equal(counts[0], counts[1]);
      }
    }
  }
  console.log(w, 'frames, p50/p95/p99/total µs', ...times.map(stats));
}
