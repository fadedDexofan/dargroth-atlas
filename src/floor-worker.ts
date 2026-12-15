// Opening another locale can interrupt module loading. Load the dependency
// from a classic worker so a rejected import has a handler during navigation.

let floor: PlanWorkerFloor | undefined;

let scene: ReturnType<PlanWorkerFloor['createFloor']> | undefined;

let extent: { left: number; top: number; width: number; height: number };
self.onmessage = async ({ data }: MessageEvent<PlanWorkerJob>) => {
  try {
    floor ??= await import('./floor.js');
    paint(data, floor);
  } catch (error) {
    self.postMessage({ failed: true, message: error instanceof Error ? error.message : String(error) });
  }
};

function overview(frame: PlanWorkerFrame) {
  const { left, top, width, height } = extent;
  const zoom = Math.min(8, Math.sqrt(4400000 / (width * height)), 3300 / Math.max(width, height));

  return {
    ...frame,
    x: -left * zoom,
    y: -top * zoom,
    width: width * zoom,
    height: height * zoom,
    zoom,
    angle: 0,
    pad: 0,
    r: 1,
  };
}

function paint({ source, frame, preview }: PlanWorkerJob, { createFloor, renderFloor }: PlanWorkerFloor) {
  if (source) {
    scene = createFloor(source);
    let left = 0,
      top = 0,
      right = 380,
      bottom = 380;
    for (const ring of source.data) {
      for (let i = 2; i < ring.length; i += 2) {
        const x = ring[i];
        const z = ring[i + 1];
        if (x === undefined || z === undefined) throw RangeError('Incomplete floor outline');
        left = Math.min(left, x / 100);
        top = Math.min(top, z / 100);
        right = Math.max(right, x / 100);
        bottom = Math.max(bottom, z / 100);
      }
    }

    extent = { left: left - 6, top: top - 6, width: right - left + 12, height: bottom - top + 12 };
  }

  if (!scene) throw Error('Missing floor source');
  const view = preview ? overview(frame) : frame;
  const { width, height, r, pad } = view;
  const canvas = new OffscreenCanvas(Math.ceil((width + 2 * pad) * r), Math.ceil((height + 2 * pad) * r));
  // Rasterize paths here. Large compound strokes can stall the GPU command queue.
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw Error('PlanWorkerFloor canvas unavailable');
  ctx.setTransform(r, 0, 0, r, pad * r, pad * r);
  renderFloor(ctx, scene, view);
  const image = canvas.transferToImageBitmap();
  self.postMessage({ image, view, preview }, { transfer: [image] });
}
