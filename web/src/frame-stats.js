// Count actual redraws. A standalone animation loop would measure the display.
const idle = 1200;

/** @returns {(now?: number, continuous?: boolean) => string | undefined} */
export function frameMeter() {
  let start = 0,
    count = 0;
  /** @type {number | undefined} */
  let last;

  return (now, continuous = false) => {
    if (now == null || last == null || now < last || (!continuous && now - last >= idle)) {
      start = now ?? 0;
      last = now;
      count = 0;

      return '—';
    }

    if (last === now) return;
    last = now;
    count++;
    if (now - start < 500) return;
    const fps = Math.round((1000 * count) / (now - start));
    start = now;
    count = 0;

    return fps ? String(fps) : '<1';
  };
}

const sample = frameMeter();
/** @typedef {'WebGL 2' | 'Canvas 2D' | 'Rust · WASM'} Backend */
/** @type {HTMLDivElement} */
let badge;
/** @type {HTMLElement} */
let value;
/** @type {HTMLElement} */
let label;
/** @type {HTMLElement} */
let engine;
/** @type {HTMLCanvasElement | undefined} */
let surface;
/** @type {Backend | undefined} */
let renderer;
/** @type {ReturnType<typeof setTimeout>|0} */
let timer = 0;
let enabled = false,
  deadline = 0;

/** @param {string} fps */
function show(fps) {
  const text = fps + ' FPS';
  if (value.textContent !== text) value.textContent = text;
}

/** @type {readonly number[] | undefined} */
let previous;
let probing = false,
  motion = false;

function pause() {
  clearTimeout(timer);
  timer = 0;
  sample();
  motion = false;
  if (badge.dataset.state !== 'paused') badge.dataset.state = 'paused';
}

function expire() {
  const remaining = deadline - performance.now();
  if (remaining > 0) timer = setTimeout(expire, remaining);
  else pause();
}

function sync() {
  pause();
  previous = undefined;
  probing = false;
  badge.remove();
  if (enabled && surface && renderer) {
    show('…');
    badge.dataset.state = 'loading';
    label.textContent = renderer;
    // The software path already names the kernel in the renderer field.
    engine.textContent = renderer === 'Rust · WASM' ? 'CPU' : 'Rust/WASM';
    surface.after(badge);
  }
}

// Redraw a stationary scene just long enough for the first reading. After
// that, Live messages, texture uploads and other incidental paints stay out
// of the motion sample. Never bypass the scene cache with diagnostics off.
/**
 * @param {HTMLCanvasElement} canvas
 */
export function probeFrame(canvas) {
  return probing && canvas === surface && !document.hidden;
}

function redraw() {
  surface?.dispatchEvent(new Event('atlas-stats'));
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {Backend} backend
 * @param {number} now
 * @param {readonly number[]} pose
 */
export function recordFrame(canvas, backend, now, pose, ready = true, drawn = true) {
  if (surface !== canvas || renderer !== backend) {
    surface = canvas;
    renderer = backend;
    if (enabled) sync();
  }

  if (!enabled || !backend || document.hidden) return;
  const last = previous;
  const moving = last !== undefined && pose.some((n, i) => n !== last[i]);
  previous = pose;

  if (!moving && !ready) {
    if (probing) badge.dataset.state = 'loading';
    probing = false;
    sample();

    return;
  }

  if (moving !== motion) {
    sample();
    motion = moving;
  }

  if (badge.dataset.state === 'loading') {
    probing = true;
    badge.dataset.state = 'sampling';
    redraw();

    return;
  }

  if (!drawn || (!moving && !probing)) return;
  const fps = sample(now, probing);
  if (fps && fps !== '—') {
    probing = false;
    show(fps);
    if (!moving) {
      pause();

      return;
    }

    badge.dataset.state = 'moving';
  }

  if (probing) redraw();
  else if (moving) {
    deadline = performance.now() + idle;
    if (!timer) timer = setTimeout(expire, idle);
  }
}

// Use the same exclusion margin as the relief ruler. Exported plans
// have no on-screen controls.
/**
 * @param {HTMLCanvasElement} canvas
 */
export function frameControls(canvas) {
  if (!enabled || surface !== canvas || !badge.isConnected) return [];
  const x = badge.offsetLeft,
    y = badge.offsetTop;

  return [[x - 16, x + badge.offsetWidth + 16, y - 16, y + badge.offsetHeight + 16]];
}

/**
 * @param {string} key
 */
export function initFrameStats(key) {
  badge = document.createElement('div');
  badge.className = 'frameStats';
  value = document.createElement('strong');
  label = document.createElement('span');
  engine = document.createElement('small');
  badge.append(value, label, engine);
  const switches = Array.from(document.querySelectorAll('[data-frame-stats]')).filter(
    (el) => el instanceof HTMLInputElement,
  );
  try {
    enabled = localStorage.getItem(key) === '1';
  } catch {
    enabled = false;
  }

  for (const box of switches) {
    box.checked = enabled;
    box.addEventListener('change', () => {
      enabled = box.checked;
      for (const other of switches) other.checked = enabled;
      try {
        localStorage.setItem(key, enabled ? '1' : '0');
      } catch {}

      sync();
      redraw();
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (!enabled) return;
    if (document.hidden) {
      const unfinished = probing || badge.dataset.state === 'loading';
      pause();
      previous = undefined;
      if (unfinished) badge.dataset.state = 'loading';
      probing = false;
    } else if (badge.dataset.state === 'loading') redraw();
  });
}
