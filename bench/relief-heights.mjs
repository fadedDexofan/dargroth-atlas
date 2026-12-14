// Isolate marker-height lookup from canvas paint and browser scheduling.
// Every timed run starts with a cold lookup, including building the grid.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { floorHeightLookup, terrain } from '../web/src/surface.js';

const read = (name) => JSON.parse(readFileSync('web/data/v0.4/' + name + '.json'));
const { poi, routes } = read('places');

// Full scan from 0.26.8, with the same first-on-tie order.
function reference(model) {
  return (x, z) => {
    let best = Infinity,
      value = 0;
    for (let k = 0; k < model.floorCount; k += 3) {
      const d = (model.xyz[k] - x) ** 2 + (model.xyz[k + 1] - z) ** 2;
      if (d < best) {
        best = d;
        value = model.xyz[k + 2];
      }
    }
    return value;
  };
}

for (const [tier, rows] of poi.entries()) {
  const g = read('geometry-' + (tier + 1));
  const mesh = terrain(g.data, g.terrainMask, read('survey-' + (tier + 1)));
  for (const count of [0, 100, 500]) {
    const notes = Array.from({ length: count }, (_, i) => rows[Math.floor((i * rows.length) / count)].slice(1, 3));
    const points = [...routes[tier], ...notes];
    const times = [[], []];
    for (let run = -2; run < 10; run++) {
      const results = [];
      for (const i of run % 2 ? [1, 0] : [0, 1]) {
        const start = process.cpuUsage();
        const height = i ? floorHeightLookup(mesh) : reference(mesh);
        results[i] = points.map(([x, z]) => height(x, z));
        if (run >= 0) times[i].push(process.cpuUsage(start).user);
      }
      assert.deepEqual(results[1], results[0]);
    }
    const medians = times.map((t) => t.sort((a, b) => a - b)[4]);
    console.log(tier + 1, count, 'notes, p50 user CPU (µs), scan / candidate', ...medians);
  }
}
