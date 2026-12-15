import type { Frame, Result, Source, Reply, Job } from './floor.js';
import { hatch } from './floor.js';
import { previewTransform } from './viewport.js';

function project(ctx: CanvasRenderingContext2D, { image, view, preview }: Result, frame: Frame) {
  const k = frame.zoom / view.zoom;
  ctx.save();
  ctx.translate(frame.x, frame.y);
  ctx.rotate(frame.angle - view.angle);
  ctx.scale(k / view.r, k / view.r);
  if (view.boundary && preview) {
    // During a gesture the projected overview may cover only part of the
    // viewport. Extend its hatch outside the bitmap, never across the map.
    const outside = new Path2D();
    const radius = Math.ceil((Math.hypot(frame.width, frame.height) * view.r) / k);
    const origin = ctx.getTransform().inverse().transformPoint({ x: 0, y: 0 });
    const left = origin.x - radius,
      top = origin.y - radius;
    outside.rect(left, top, 2 * radius, 2 * radius);
    outside.rect(-view.x * view.r, -view.y * view.r, image.width, image.height);
    ctx.save();
    ctx.clip(outside, 'evenodd');
    ctx.translate(-view.x * view.r, -view.y * view.r);
    ctx.scale(view.r, view.r);
    hatch(ctx, left / view.r + view.x, top / view.r + view.y, (2 * radius) / view.r, (2 * radius) / view.r);
    ctx.restore();
  }
  ctx.drawImage(image, -(view.x + view.pad) * view.r, -(view.y + view.pad) * view.r);
  ctx.restore();
}

function matches(a: Frame | null | undefined, b: Frame) {
  return (
    a &&
    a.zoom === b.zoom &&
    a.angle === b.angle &&
    a.x === b.x &&
    a.y === b.y &&
    a.width === b.width &&
    a.height === b.height &&
    a.r === b.r
  );
}

// One job in flight, one latest view. Floor work can never queue behind
// an entire wheel gesture. A new scene or spoiler setting invalidates both images.
export function createFloorCache(invalidate: () => void) {
  let planned: Frame | null | undefined;

  let worker: Worker | null | undefined;

  let scene: Source;

  let sent: Source | null | undefined;

  let task: number | null | undefined;

  let base: Result | null | undefined;

  let detail: Result | null | undefined;

  let timer: ReturnType<typeof setTimeout> | undefined;

  let signature: string | undefined;
  let generation = 0;
  let direct = typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined';

  function clear() {
    base?.image.close();
    detail?.image.close();
    planned = base = detail = null;
    clearTimeout(timer);
    generation++;
  }

  function fallback() {
    worker?.terminate();
    worker = null;
    direct = true;
    clear();
    sent = null;
    invalidate();
  }

  function receive({ data }: MessageEvent<Reply>) {
    if (data.failed) {
      if (data.message) console.warn('Floor worker failed', data.message);

      return fallback();
    }

    const old = task;
    task = null;
    planned = null;
    if (old !== generation) data.image.close();
    else if (data.preview) base = data;
    else {
      detail?.image.close();
      detail = data;
    }

    invalidate();
  }

  function request(frame: Frame, preview: boolean) {
    if (task || direct) return;
    try {
      if (!worker) {
        worker = new Worker(new URL('./floor-worker.js', import.meta.url));
        worker.onmessage = receive;
        worker.onerror = fallback;
        worker.onmessageerror = fallback;
      }

      task = generation;
      const pad =
        preview || frame.width * frame.height * frame.r ** 2 > 5_000_000 ? 0 : Math.floor(88 * frame.r) / frame.r;

      const job: Job = {
        source: sent === scene ? null : scene,
        frame: { ...frame, pad },
        preview,
      };
      worker.postMessage(job);
      sent = scene;
    } catch {
      fallback();
    }
  }

  function draw(ctx: CanvasRenderingContext2D, source: Source, frame: Frame) {
    // Keep the worker surface within a bounded allocation on high-DPI displays.
    if (direct || !frame.width || !frame.height || frame.width * frame.height * frame.r ** 2 > 10_000_000) return false;
    const key = [frame.furniture, frame.secrets, !!frame.boundary].join('/');
    if (source !== scene || signature !== key) {
      clear();
      scene = source;
      signature = key;
    }

    if (!base) {
      request(frame, true);

      return false;
    }

    const { width, height, angle, zoom, x, y } = frame;
    const view = detail?.view;
    const exact = matches(view, frame);
    const nearby =
      view &&
      angle === view.angle &&
      width === view.width &&
      height === view.height &&
      previewTransform(view, x, y, zoom);
    // A zoomed-out overview must not show interiors below the reveal threshold.
    const next = detail && (exact || nearby) ? detail : base;
    const safe = !frame.furniture || ![0, 3].includes(source.mode) || next.view.zoom >= 3 === zoom >= 3;
    if (safe) project(ctx, next, frame);
    if (!matches(planned, frame)) {
      clearTimeout(timer);
      planned = frame;
      if (!exact && !task) timer = setTimeout(() => request(frame, false), 110);
    }

    return safe;
  }

  return { draw };
}
