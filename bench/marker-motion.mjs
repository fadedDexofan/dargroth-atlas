import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { lightPoint } from '../web/src/map-layers.js';

// Compare marker CPU time on the same catalog and verify the full layout before timing.
// Run from the candidate tree with a baseline checkout as the first argument.
const previous = await import(pathToFileURL(process.argv[2] + '/web/src/interiors.js'));
const current = await import('../web/src/interiors.js');
const timer = () => performance.now() * 1000;
const stats = (times) => {
  times.sort((a, b) => a - b);
  return [
    times.length,
    ...[0.5, 0.95, 0.99].map((p) => Math.round(times[Math.ceil(times.length * p) - 1])),
    Math.round(times.reduce((sum, t) => sum + t, 0)),
  ];
};
const read = (name) => JSON.parse(readFileSync('web/data/v0.4/' + name + '.json'));
const { poi, routes } = read('places');
const scenes = read('interactions');
const loot = read('interiors');
const lights = read('lights');
for (const [w, h] of [
  [390, 650],
  [1280, 650],
]) {
  const times = [[], []];
  for (let tier = 0; tier < 4; tier++) {
    const rows = [
      ...poi[tier],
      ...loot[tier].items,
      ...scenes[tier].points,
      ...lights[tier].map((r) => lightPoint(r, (x) => x)),
    ].sort((a, b) => b[0] - a[0]);
    const controls = [
      [-8, 245, 0, 76],
      [w - 78, w, 0, 240],
      [0, 160, h - 52, h],
    ];
    for (let round = -2; round < 18; round++) {
      for (let i = 0; i < 36; i++) {
        const [ox, oy] = routes[tier][i % routes[tier].length];
        const yaw = 0.7 * i,
          pitch = 0.22 + (i % 7) * 0.14,
          scale = [2, 5, 8, 12, 20, 45][i % 6];
        const cos = Math.cos(yaw),
          sin = Math.sin(yaw),
          tilt = Math.sin(pitch),
          rise = Math.cos(pitch);
        const project = (u, v, y = 0) => [
          w / 2 + scale * ((u - ox) * cos - (v - oy) * sin),
          h / 2 + scale * (((u - ox) * sin + (v - oy) * cos) * tilt - y * 1.5 * rise),
        ];
        const reserved = routes[tier]
          .map(([u, v]) => project(u, v))
          .filter(([x, y]) => x >= 0 && x <= w && y >= 0 && y <= h);
        const args = [rows, project, w, h, reserved, scale, controls];
        if (round === -2) assert.deepEqual(current.layoutScene(...args), previous.layoutScene(...args));
        const counts = [];
        const fns = [previous.layoutScene, current.layoutScene];
        for (const q of (i + round) % 2 ? [0, 1] : [1, 0]) {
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
