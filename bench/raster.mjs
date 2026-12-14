import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import process from 'node:process';

// Keep the input catalog fixed while switching between checkouts of the renderer.
const { schematic, raster } = await import(
  pathToFileURL((process.argv[2] ?? '.') + '/web/src/surface.js')
);
const read = (name) => JSON.parse(readFileSync('web/data/v0.4/' + name + '.json'));
let times = [];
for (let i = 1; i <= 4; i++) {
  const g = read('geometry-' + i),
    m = schematic(
      g.data,
      g.terrainMask,
      read('survey-' + i),
      read('interiors')[i - 1].props,
      read('containers-' + i),
      read('backing-' + i),
    );
  const hash = createHash('sha256'),
    ctx = {
      canvas: { width: 640, height: 360 },
      createImageData(w, h) {
        return { data: new Uint8ClampedArray(w * h * 4) };
      },
      putImageData(im) {
        hash.update(im.data);
      },
    };
  const route = read('places').routes[i - 1];
  // One warm-up sweep. Timings include hashing the rendered pixels, but exclude picking.
  for (let rep = 0; rep < 5; rep++)
    for (let j = 0; j < 16; j++) {
      const [ox, oy] = route[j % route.length],
        pitch = j % 3 === 0 ? Math.PI / 2 : 0.3 + j / 18,
        yaw = j * 0.76;
      const t = process.cpuUsage();
      const pick = raster(
        ctx,
        m,
        {
          X: 320,
          Y: 180,
          scale: [2, 5, 18, 29, 80][j % 5],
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
      for (let y = 4; y < 360; y += 41)
        for (let x = 3; x < 640; x += 47) hash.update(JSON.stringify(pick(x, y)));
      for (let k = 0; k < 3; k++) hash.update(String(pick.container(320 + k * 3, 180 - k * 4)));
    }

  console.log(i, hash.digest('hex'));
}

times.sort((a, b) => a - b);
console.log(
  'User CPU, microseconds (p50 / p95 / p99 / total)',
  times[Math.floor(times.length * 0.5)],
  times[Math.floor(times.length * 0.95)],
  times[Math.ceil(times.length * 0.99) - 1],
  times.reduce((a, b) => a + b, 0),
);
