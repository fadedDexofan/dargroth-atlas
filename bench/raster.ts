import { entry } from '#atlas/entry';
import assert from 'node:assert/strict';
import { containers, data, geometry, interiors, numbers, places, rasterContext, survey } from '#tests/geometry-fixture';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import process from 'node:process';
import type * as surface from '#atlas/surface';

// Keep the input catalog fixed while switching between checkouts of the renderer.
type Renderer = Pick<typeof surface, 'schematic' | 'raster'>;
function renderer(value: unknown): value is Renderer {
  return (
    !!value &&
    typeof value === 'object' &&
    'raster' in value &&
    typeof value.raster === 'function' &&
    'schematic' in value &&
    typeof value.schematic === 'function'
  );
}
const source: unknown = await import(pathToFileURL((process.argv[2] ?? '.') + '/web/src/surface.js').href);
assert.ok(renderer(source));
const { schematic, raster } = source;
const { routes } = places();
const rooms = interiors();
const times: number[] = [];
for (let i = 1; i <= 4; i++) {
  const g = geometry(i);
  const backing = data('backing-' + i);
  assert.ok(numbers(backing));
  const m = schematic(g.data, g.terrainMask, survey(i), entry(rooms, i - 1).props, containers(i), backing);
  const hash = createHash('sha256');
  const ctx = rasterContext(640, 360);
  ctx.putImageData = (image: ImageData) => {
    hash.update(image.data);
  };
  const route = entry(routes, i - 1);
  // One warm-up sweep. Timings include hashing the rendered pixels, but exclude picking.
  for (let rep = 0; rep < 5; rep++)
    for (let j = 0; j < 16; j++) {
      const [ox, oy] = entry(route, j % route.length),
        pitch = j % 3 === 0 ? Math.PI / 2 : 0.3 + j / 18,
        yaw = j * 0.76;
      const t = process.cpuUsage();
      const pick = raster(
        ctx,
        m,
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

  console.log(i, hash.digest('hex'));
}

times.sort((a, b) => a - b);
console.log(
  'User CPU, microseconds (p50 / p95 / p99 / total)',
  entry(times, Math.floor(times.length * 0.5)),
  entry(times, Math.floor(times.length * 0.95)),
  entry(times, Math.ceil(times.length * 0.99) - 1),
  times.reduce((a, b) => a + b, 0),
);
