import assert from 'node:assert/strict';
import { test } from 'vitest';
import { createFloorCache } from '../web/src/floor-cache.js';

const frame = {
  x: 0,
  y: 0,
  angle: 0,
  zoom: 7,
  width: 800,
  height: 500,
  r: 1,
  furniture: true,
  secrets: true,
};

function setup(t) {
  const jobs = [],
    images = [];
  let worker,
    paints = 0;
  const previous = Object.getOwnPropertyDescriptors(globalThis);
  globalThis.Worker = class {
    constructor() {
      worker = this;
    }
    postMessage(job) {
      jobs.push(job);
    }
    terminate() {
      worker = null;
    }
  };
  globalThis.OffscreenCanvas = class {};
  t.onTestFinished(() => {
    for (const name of ['Worker', 'OffscreenCanvas']) {
      if (previous[name]) Object.defineProperty(globalThis, name, previous[name]);
      else delete globalThis[name];
    }
  });
  const ctx = {
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    scale() {},
    drawImage(image) {
      images.push(image);
    },
  };
  const cache = createFloorCache(() => paints++);
  const source = { mode: 0 };

  return {
    jobs,
    images,
    draw: (changes = {}, layer = source) => cache.draw(ctx, layer, { ...frame, ...changes }),
    fail: () => worker.onerror(),
    failImport: () => worker.onmessage({ data: { failed: true } }),
    finish() {
      const { frame: view, preview } = jobs.shift();
      const image = {
        closed: false,
        close() {
          this.closed = true;
        },
      };
      const count = paints;
      worker.onmessage({ data: { image, view, preview } });
      assert.equal(paints, count + 1);

      return image;
    },
  };
}

test('changing tier or hiding secrets discards in-flight and cached images', (t) => {
  const c = setup(t);
  assert.equal(c.draw(), false);
  const tier = { mode: 0 };
  assert.equal(c.draw({}, tier), false);
  assert.equal(c.jobs.length, 1);
  assert.ok(c.finish().closed);
  assert.equal(c.draw({}, tier), false);
  assert.equal(c.jobs[0].source, tier);
  const base = c.finish();
  assert.equal(c.draw({}, tier), true);
  assert.equal(c.draw({ secrets: false }, tier), false);
  assert.ok(base.closed);
  assert.equal(c.jobs[0].frame.secrets, false);
  assert.deepEqual(c.images, [base]);
});

test('zoom reuses the overview, refines only the last view and preserves the furniture threshold', async (t) => {
  const c = setup(t);
  c.draw();
  const base = c.finish();
  assert.equal(c.draw({ zoom: 2 }), false);
  for (let x = 0; x < 50; x++) assert.equal(c.draw({ x }), true);
  assert.equal(c.jobs.length, 0);
  assert.equal(c.images.length, 50);
  assert.ok(c.images.every((image) => image === base));
  await new Promise((resolve) => setTimeout(resolve, 160));
  assert.equal(c.jobs.length, 1);
  assert.equal(c.jobs[0].frame.x, 49);
  assert.equal(c.jobs[0].source, null);
  const detail = c.finish();
  assert.equal(c.draw({ x: 49 }), true);
  assert.equal(c.images.at(-1), detail);
  c.fail();
  assert.ok(base.closed && detail.closed);
  assert.equal(c.draw(), false);
  assert.equal(c.jobs.length, 0);
});

test('an interrupted worker import switches to direct drawing without a blank frame', (t) => {
  const c = setup(t);
  assert.equal(c.draw(), false);
  c.failImport();
  assert.equal(c.draw(), false);
  assert.equal(c.images.length, 0);
  assert.equal(c.jobs.length, 1);
});
