import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import type { TestContext } from 'vitest';
import type { Frame, Job, Reply } from '#atlas/floor';
import { entry } from '#atlas/entry';
import { floorSource, rasterContext } from '#tests/geometry-fixture';
import { createFloorCache } from '#atlas/floor-cache';

const frame: Frame = {
  pad: 0,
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

function setup(t: TestContext) {
  const jobs: Job[] = [];
  const images: CanvasImageSource[] = [];
  const active: { worker?: TestWorker } = {};
  let paints = 0;
  class TestWorker {
    onmessage?: (event: { data: Reply }) => void;
    onerror?: () => void;
    constructor() {
      active.worker = this;
    }
    postMessage(job: Job) {
      jobs.push(job);
    }
    terminate() {
      delete active.worker;
    }
  }
  function send(data: Reply) {
    assert.ok(active.worker?.onmessage);
    active.worker.onmessage({ data });
  }
  vi.stubGlobal('Worker', TestWorker);
  vi.stubGlobal('OffscreenCanvas', class {});
  t.onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  const ctx = rasterContext(frame.width, frame.height, (image) => images.push(image));
  const cache = createFloorCache(() => paints++);
  const source = floorSource(0);

  return {
    jobs,
    images,
    draw: (changes: Partial<Frame> = {}, layer = source) => cache.draw(ctx, layer, { ...frame, ...changes }),
    fail() {
      assert.ok(active.worker?.onerror);
      active.worker.onerror();
    },
    failImport: () => send({ failed: true, message: '' }),
    finish() {
      const job = jobs.shift();
      assert.ok(job);
      const { frame: view, preview } = job;
      const image = {
        width: view.width,
        height: view.height,
        closed: false,
        close() {
          this.closed = true;
        },
      };
      const count = paints;
      send({ image, view, preview });
      assert.equal(paints, count + 1);

      return image;
    },
  };
}

test('changing tier or hiding secrets discards in-flight and cached images', (t) => {
  const c = setup(t);
  assert.equal(c.draw(), false);
  const tier = floorSource(0);
  assert.equal(c.draw({}, tier), false);
  assert.equal(c.jobs.length, 1);
  assert.ok(c.finish().closed);
  assert.equal(c.draw({}, tier), false);
  assert.equal(entry(c.jobs, 0).source, tier);
  const base = c.finish();
  assert.equal(c.draw({}, tier), true);
  assert.equal(c.draw({ secrets: false }, tier), false);
  assert.ok(base.closed);
  assert.equal(entry(c.jobs, 0).frame.secrets, false);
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
  assert.equal(entry(c.jobs, 0).frame.x, 49);
  assert.equal(entry(c.jobs, 0).source, null);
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

test('toggling the navigation boundary rejects stale hatching even during a worker job', (t) => {
  const c = setup(t);
  assert.equal(c.draw(), false);
  const base = c.finish();
  assert.equal(c.draw({ boundary: true }), false);
  assert.ok(base.closed);
  assert.equal(entry(c.jobs, 0).frame.boundary, true);
  assert.equal(c.draw({ boundary: false }), false);
  assert.ok(c.finish().closed);
  assert.equal(c.draw(), false);
  const fresh = c.finish();
  assert.equal(c.draw(), true);
  assert.deepEqual(c.images, [fresh]);
});
