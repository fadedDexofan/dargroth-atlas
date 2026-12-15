import { entry } from '#atlas/entry';
// Compare terrain colour and depth picking against another checkout.
// Both renderers receive the current geometry, camera and cut plane.
import assert from 'node:assert/strict';
import { geometry, interiors, places, rasterContext, survey } from '#tests/geometry-fixture';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { raster, terrain, type Surface, type View } from '#atlas/surface';

assert(process.argv[2], 'Usage: node bench/relief-parity.ts <reference checkout>');
const before: unknown = await import(pathToFileURL(resolve(process.argv[2], 'web/src/surface.js')).href);
function renderer(value: unknown): value is { raster: typeof raster } {
  return !!value && typeof value === 'object' && 'raster' in value && typeof value.raster === 'function';
}
assert.ok(renderer(before));
assert.notEqual(before.raster, raster, 'Choose a different checkout');
const rooms = interiors();
const { routes } = places();

function draw(render: typeof raster, scene: Surface, view: View, k: number) {
  const ctx = rasterContext(view.X * 2, view.Y * 2);
  const output: { pixels?: Uint8ClampedArray } = {};
  ctx.putImageData = (image: ImageData) => {
    output.pixels = image.data;
  };
  const pick = render(ctx, scene, view, k % 5 === 1 ? 2 : 10, k % 8 !== 0, k % 4 !== 1);
  const points = Array.from({ length: 100 }, (_, j) => pick((j * 37) % ctx.canvas.width, (j * 47) % ctx.canvas.height));

  assert.ok(output.pixels);
  return { points, pixels: Buffer.from(output.pixels) };
}

for (let i = 0; i < 4; i++) {
  const n = i + 1;
  const { data, terrainMask } = geometry(n);
  const scene = terrain(data, terrainMask, survey(n), entry(rooms, i).props);
  const [ox, oy] = entry(entry(routes, i), 0);

  for (let k = 0; k < 100; k++) {
    const angle = -0.48 + 0.047 * k;
    const pitch = 0.3 + 0.11 * (k % 12);
    const settled = k % 3 === 2;
    const scale = k % 7 === 1 ? 1.5 : 7 + 0.39 * k;
    const view = {
      X: settled ? 240 : 414,
      Y: settled ? 144 : 217,
      cos: Math.cos(angle),
      sin: Math.sin(angle),
      tilt: Math.sin(pitch),
      rise: Math.cos(pitch),
      stretch: 1 + (k % 4),
      scale,
      detailScale: settled ? scale : scale * 2,
      ox: ox + Math.cos(k * 0.3) * 6,
      oy: oy + Math.sin(k * 0.7) * 6,
    };
    const reference = draw(before.raster, scene, view, k);
    const current = draw(raster, scene, view, k);
    const where = `tier ${n}, view ${k}`;
    assert(current.pixels.equals(reference.pixels), 'Colour mismatch at ' + where);
    assert.deepEqual(current.points, reference.points, 'Picking mismatch at ' + where);
  }

  console.log(`Tier ${n} matched 100 images and 10000 picks`);
}
