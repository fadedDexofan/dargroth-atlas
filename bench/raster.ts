import { entry } from '#atlas/entry';
import assert from 'node:assert/strict';
import { containers, data, geometry, interiors, numbers, places, rasterContext, survey } from '#tests/geometry-fixture';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import process from 'node:process';
import { schematic, type raster as drawRaster } from '#atlas/surface';

// Build the same scene for both rasterizers. Support meshes and bell geometry
// are inputs to the timed draw, just like the camera and container catalog.
function renderer(value: unknown): value is { raster: typeof drawRaster } {
  return !!value && typeof value === 'object' && 'raster' in value && typeof value.raster === 'function';
}
async function load(root: string) {
  const source: unknown = await import(pathToFileURL(root + '/web/src/surface.js').href);
  assert.ok(renderer(source));
  return { root, raster: source.raster, times: [] as number[] };
}

const roots = process.argv.slice(2);
assert.ok(roots.length <= 2, 'Usage: node bench/raster.ts [reference [candidate]]');
const builds = await Promise.all((roots.length ? roots : ['.']).map(load));
const deltas: number[] = [];
const { routes } = places();
const rooms = interiors();
for (let i = 1; i <= 4; i++) {
  const g = geometry(i);
  const backing = data('backing-' + i);
  assert.ok(numbers(backing));
  const m = schematic(g.data, g.terrainMask, survey(i), entry(rooms, i - 1).props, containers(i), backing);
  const runs = builds.map((build) => {
    const hash = createHash('sha256');
    const ctx = rasterContext(640, 360);
    ctx.putImageData = (image: ImageData) => {
      hash.update(image.data);
    };
    // Isolate per-model buffers even if both arguments name the same build.
    return { ...build, hash, ctx, model: { ...m } };
  });
  const route = entry(routes, i - 1);
  // One warm-up sweep. Timings include hashing the rendered pixels, but exclude picking.
  for (let rep = 0; rep < 5; rep++)
    for (let j = 0; j < 16; j++) {
      const [ox, oy] = entry(route, j % route.length),
        pitch = j % 3 === 0 ? Math.PI / 2 : 0.3 + j / 18,
        yaw = j * 0.76;
      // For each camera position, measure each build first on two of the four passes.
      for (let k = 0; k < runs.length; k++) {
        const { ctx, model, hash, raster, times } = entry(runs, (j + rep + k) % runs.length);
        const t = process.cpuUsage();
        const pick = raster(
          ctx,
          model,
          {
            X: 320,
            Y: 180,
            scale: entry([2, 5, 18, 29, 80], j % 5),
            ox,
            oy,
            stretch: j % 2 ? 0.5 : 1.8,
            cos: Math.cos(yaw),
            sin: Math.sin(yaw),
            tilt: Math.sin(pitch),
            rise: Math.cos(pitch),
          },
          j % 4 === 1 ? 0 : 10,
          j % 4 !== 2,
          j % 6 !== 2,
        );
        if (rep) times.push(process.cpuUsage(t).user);
        for (let y = 4; y < 360; y += 41) for (let x = 3; x < 640; x += 47) hash.update(JSON.stringify(pick(x, y)));
        for (let k = 0; k < 3; k++) hash.update(String(pick.container(320 + k * 3, 180 - k * 4)));
      }
    }
  const digests = runs.map(({ hash }) => hash.digest('hex'));
  assert.equal(new Set(digests).size, 1, 'Frame or pick mismatch on tier ' + i);
  console.log(i, entry(digests, 0));
}

for (const { root, times } of builds) {
  if (builds.length > 1) console.log(root);
  const sorted = times.slice().sort((a, b) => a - b);
  console.log(
    'User CPU, microseconds (p50 / p95 / p99 / total)',
    entry(sorted, Math.floor(sorted.length * 0.5)),
    entry(sorted, Math.floor(sorted.length * 0.95)),
    entry(sorted, Math.ceil(sorted.length * 0.99) - 1),
    times.reduce((a, b) => a + b, 0),
  );
}
const [reference, candidate] = builds;
if (reference && candidate) {
  for (const [idx, elapsed] of candidate.times.entries()) deltas.push(elapsed - entry(reference.times, idx));
  deltas.sort((a, b) => a - b);
  const mid = deltas.length / 2;
  console.log('Median paired CPU change, microseconds', (entry(deltas, mid - 1) + entry(deltas, mid)) / 2);
}
