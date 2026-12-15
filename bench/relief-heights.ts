import { entry, required } from '#atlas/entry';
// Isolate marker-height lookup from canvas paint and browser scheduling.
// Every timed run starts with a cold lookup, including building the grid.
import assert from 'node:assert/strict';
import { pairOrder, geometry, places, survey } from '#tests/geometry-fixture';
import process from 'node:process';
import { floorHeightLookup, terrain, type Surface } from '#atlas/surface';

const { poi, routes } = places();

// The independent full scan retains the first point on ties.
function reference(model: Surface) {
  return (x: number, z: number) => {
    let best = Infinity,
      value = 0;
    for (let k = 0; k < model.floorCount; k += 3) {
      const d = (required(model.xyz[k]) - x) ** 2 + (required(model.xyz[k + 1]) - z) ** 2;
      if (d < best) {
        best = d;
        value = required(model.xyz[k + 2]);
      }
    }
    return value;
  };
}

for (const [tier, rows] of poi.entries()) {
  const g = geometry(tier + 1);
  const mesh = terrain(g.data, g.terrainMask, survey(tier + 1));
  for (const count of [0, 100, 500]) {
    const notes = Array.from({ length: count }, (_, i): [number, number] => {
      const [, x, z] = entry(rows, Math.floor((i * rows.length) / count));
      return [x, z];
    });
    const points = [...entry(routes, tier), ...notes];
    const times: [number[], number[]] = [[], []];
    for (let run = -2; run < 10; run++) {
      const results = [];
      for (const i of pairOrder(run + 1)) {
        const start = process.cpuUsage();
        const height = i ? floorHeightLookup(mesh) : reference(mesh);
        results[i] = points.map(([x, z]) => height(x, z));
        if (run >= 0) times[i].push(process.cpuUsage(start).user);
      }
      assert.deepEqual(results[1], results[0]);
    }
    const medians = times.map((t) =>
      entry(
        t.sort((a, b) => a - b),
        4,
      ),
    );
    console.log(tier + 1, count, 'notes, p50 user CPU (µs), scan / candidate', ...medians);
  }
}
