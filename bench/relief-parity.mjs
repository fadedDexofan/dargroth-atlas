// Compare terrain colour and depth picking against another checkout.
// Both renderers receive the current geometry, camera and cut plane.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { raster, terrain } from '../docs/src/surface.js';

assert(process.argv[2], 'Usage: node bench/relief-parity.mjs <reference checkout>');
const before = await import(pathToFileURL(resolve(process.argv[2], 'docs/src/surface.js')));
assert.notEqual(before.raster, raster, 'Choose a different checkout');
const load = (name) => JSON.parse(readFileSync(`docs/data/v0.4/${name}.json`));
const rooms = load('interiors');
const { routes } = load('places');

function draw(render, scene, view, k) {
  const ctx = {
    canvas: { width: view.X * 2, height: view.Y * 2 },
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData(image) {
      this.pixels = image.data;
    },
  };
  const pick = render(ctx, scene, view, k % 5 === 1 ? 2 : 10, k % 8 !== 0, k % 4 !== 1);
  const points = Array.from({ length: 100 }, (_, j) =>
    pick((j * 37) % ctx.canvas.width, (j * 47) % ctx.canvas.height),
  );

  return { points, pixels: Buffer.from(ctx.pixels) };
}

for (let i = 0; i < 4; i++) {
  const n = i + 1;
  const { data, terrainMask } = load('geometry-' + n);
  const scene = terrain(data, terrainMask, load('survey-' + n), rooms[i].props);
  const [ox, oy] = routes[i][0];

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
