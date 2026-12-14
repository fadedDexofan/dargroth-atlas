import assert from 'node:assert/strict';
import { test } from 'vitest';

test('floor worker transfers its bitmap and reports a missing canvas context', async (t) => {
  const messages = [];
  let context = { setTransform() {}, save() {}, restore() {}, translate() {}, rotate() {}, scale() {} };
  const bitmap = {};
  const previous = Object.getOwnPropertyDescriptors(globalThis);
  t.onTestFinished(() => {
    for (const key of ['self', 'OffscreenCanvas', 'Path2D']) {
      if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
      else delete globalThis[key];
    }
  });
  globalThis.self = { postMessage: (...args) => messages.push(args) };
  globalThis.Path2D = class {};
  globalThis.OffscreenCanvas = class {
    getContext() {
      return context;
    }
    transferToImageBitmap() {
      return bitmap;
    }
  };
  await import('../web/src/floor-worker.js');
  const frame = { width: 120, height: 100, pad: 0, r: 1, x: 0, y: 0, angle: 0, zoom: 3 };
  const source = { tier: 0, mode: 1, filter: 0, data: [], outlines: [], plans: [[]] };
  await globalThis.self.onmessage({ data: { frame, source, preview: false } });
  const [[reply, transfer]] = messages;
  assert.equal(reply.image, bitmap);
  assert.equal(reply.view, frame);
  assert.deepEqual(transfer.transfer ?? transfer, [bitmap]);
  context = null;
  await globalThis.self.onmessage({ data: { frame, source: null, preview: true } });
  assert.equal(messages[1][0].failed, true);
  assert.ok(messages[1][0].message);
});
