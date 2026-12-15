import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import type { Frame, Job, Reply, Source } from '#atlas/floor';
import { entry } from '#atlas/entry';
import { createFloor, renderFloor } from '#atlas/floor';
import { floorSource, interiors, rasterContext } from '#tests/geometry-fixture';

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

test('the Bell keeps its opening, side supports and axle on the main plan only', (t) => {
  vi.stubGlobal(
    'Path2D',
    class {
      moveTo() {}
      lineTo() {}
      closePath() {}
    },
  );
  t.onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  const bell = entry(interiors(), 0).props.find((p) => p[0] === 'bell');
  assert.ok(bell);
  const circles: number[] = [];
  const boxes: number[][] = [];
  const ctx = rasterContext(600, 400);
  ctx.arc = (_x, _z, r) => {
    circles.push(r);
  };
  ctx.fillRect = (...args) => {
    boxes.push(args);
  };
  ctx.strokeRect = () => {};
  const frame: Frame = {
    x: 300 - 129.5 * 10,
    y: 200 - 242.5 * 10,
    angle: 0,
    zoom: 10,
    r: 1,
    pad: 0,
    width: 600,
    height: 400,
    furniture: true,
    secrets: false,
  };
  const source: Source = { ...floorSource(0), plans: [[], [], [], [], [], []], contours: [[], [], []], props: [bell] };
  renderFloor(ctx, createFloor(source), { ...frame, furniture: false });
  renderFloor(ctx, createFloor({ ...source, filter: 2 }), frame);
  renderFloor(ctx, createFloor({ ...source, mode: 1 }), frame);
  assert.deepEqual(circles, []);
  assert.deepEqual(boxes, []);
  renderFloor(ctx, createFloor(source), frame);
  assert.deepEqual(circles, [355, 216, 176, 125, 92, 63, 33]);
  assert.deepEqual(boxes, [
    [-280, -55, 110, 110],
    [170, -55, 110, 110],
    [-280, -13, 560, 26],
  ]);
});

test('the hatch erases navigation in device space without erasing the floor or the background', (t) => {
  const composites: string[] = [];
  const copies: CanvasImageSource[] = [];
  const frame: Frame = {
    width: 600,
    height: 400,
    pad: 8,
    r: 2,
    x: 120,
    y: 250,
    zoom: 10,
    angle: 0.4,
    boundary: true,
    furniture: false,
    secrets: false,
  };
  const g = rasterContext(1232, 832, (image) => copies.push(image));
  const mask = rasterContext(1232, 832);
  let scaled: number[] = [];
  const transform = { a: 19, b: 7, c: -7, d: 19, e: 256, f: 516 };
  vi.stubGlobal('Path2D', class {});
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      width = 1232;
      height = 832;
      getContext() {
        return mask;
      }
    },
  );
  t.onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  let draws = 0;
  g.fill = () => {
    draws++;
  };
  Object.assign(g, { getTransform: () => transform });
  g.resetTransform = () => {};
  mask.scale = (...args) => {
    scaled = args;
  };
  mask.fillRect = (...args) => {
    assert.deepEqual(args, [0, 0, 616, 416]);
    composites.push('hatch');
  };
  mask.setTransform = (...args: unknown[]) => {
    assert.equal(args[0], transform);
  };
  mask.fill = () => {
    composites.push(mask.globalCompositeOperation);
  };
  const scene = createFloor({ ...floorSource(1), navigation: { data: [], mask: [], clip: {} } });
  renderFloor(g, scene, { ...frame, boundary: false });
  assert.equal(draws, 0);
  assert.equal(copies.length, 0);
  renderFloor(g, scene, frame);
  assert.deepEqual(scaled, [2, 2]);
  assert.equal(draws, 1);
  assert.equal(copies.length, 1);
  assert.deepEqual(composites, ['hatch', 'destination-out']);
});
