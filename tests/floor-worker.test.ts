import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import type { Frame, Job, Reply } from '#atlas/floor';
import { entry } from '#atlas/entry';
import { floorSource } from '#tests/geometry-fixture';

test('floor worker transfers its bitmap and reports a missing canvas context', async (t) => {
  type Message = [Reply, (Transferable[] | StructuredSerializeOptions)?];
  const messages: Message[] = [];
  const drawing = { setTransform() {}, save() {}, restore() {}, translate() {}, rotate() {}, scale() {} };
  let context: typeof drawing | null = drawing;
  const bitmap: ImageBitmap = { width: 120, height: 100, close() {} };
  const scope: {
    onmessage?: (event: { data: Job }) => Promise<void>;
    postMessage: (...args: Message) => void;
  } = { postMessage: (...args) => messages.push(args) };
  t.onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  vi.stubGlobal('self', scope);
  vi.stubGlobal('Path2D', class {});
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return context;
      }
      transferToImageBitmap() {
        return bitmap;
      }
    },
  );
  await import(import.meta.resolve('#atlas/floor-worker'));
  assert.ok(scope.onmessage);
  const frame: Frame = {
    width: 120,
    height: 100,
    pad: 0,
    r: 1,
    x: 0,
    y: 0,
    angle: 0,
    zoom: 3,
    furniture: false,
    secrets: false,
  };
  const source = floorSource(1);
  await scope.onmessage({ data: { frame, source, preview: false } });
  const [reply, transfer] = entry(messages, 0);
  assert.ok(!reply.failed && transfer);
  assert.equal(reply.image, bitmap);
  assert.equal(reply.view, frame);
  assert.deepEqual(Array.isArray(transfer) ? transfer : transfer.transfer, [bitmap]);
  context = null;
  await scope.onmessage({ data: { frame, source: null, preview: true } });
  const failure = entry(messages, 1)[0];
  assert.equal(failure.failed, true);
  assert.ok(failure.message);
});
