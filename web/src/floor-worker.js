// Opening another locale can interrupt module loading. Load the dependency
// from a classic worker so a rejected import has a handler during navigation.
/** @typedef {typeof import('./floor.js')} Floor */
/** @typedef {import('./floor.js').Frame} Frame */
/** @typedef {import('./floor.js').Job} Job */
/** @type {Floor | undefined} */
let floor;
/** @type {ReturnType<Floor['createFloor']> | undefined} */
let scene;
/** @type {{left: number, top: number, width: number, height: number}} */
let extent;
self.onmessage = async (/** @type {MessageEvent<Job>} */ { data }) => {
  try {
    floor ??= await import('./floor.js');
    paint(data, floor);
  } catch (error) {
    self.postMessage({ failed: true, message: error instanceof Error ? error.message : String(error) });
  }
};

/** @param {Frame} frame */
function overview(frame) {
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

/**
 * @param {Job} job
 * @param {Floor} renderer
 */
function paint({ source, frame, preview }, { createFloor, renderFloor }) {
  if (source) {
    scene = createFloor(source);
    let left = 0,
      top = 0,
      right = 380,
      bottom = 380;
    for (const ring of source.data) {
      for (let i = 2; i < ring.length; i += 2) {
        left = Math.min(left, ring[i] / 100);
        top = Math.min(top, ring[i + 1] / 100);
        right = Math.max(right, ring[i] / 100);
        bottom = Math.max(bottom, ring[i + 1] / 100);
      }
    }

    extent = { left: left - 6, top: top - 6, width: right - left + 12, height: bottom - top + 12 };
  }

  if (!scene) throw Error('Missing floor source');
  const view = preview ? overview(frame) : frame;
  const { width, height, r, pad } = view;
  const canvas = new OffscreenCanvas(
    Math.ceil((width + 2 * pad) * r),
    Math.ceil((height + 2 * pad) * r),
  );
  // Rasterize paths here. Large compound strokes can stall the GPU command queue.
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw Error('Floor canvas unavailable');
  ctx.setTransform(r, 0, 0, r, pad * r, pad * r);
  renderFloor(ctx, scene, view);
  const image = canvas.transferToImageBitmap();
  self.postMessage({ image, view, preview }, { transfer: [image] });
}
