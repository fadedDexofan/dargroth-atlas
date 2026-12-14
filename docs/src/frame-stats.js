// Count completed draws, using the browser's frame timestamp. A second
// animation loop would measure the display even when the map is idle.
const idle = 1200;

export function frameMeter() {
  let start, last, count;

  return (now) => {
    if (now == null || last == null || now < last || now - last >= idle) {
      start = last = now;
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

    return String(fps);
  };
}

const sample = frameMeter();
let badge, value, label, enabled, surface, renderer, timer, deadline;

function show(fps) {
  const text = fps + ' FPS';
  if (value.textContent !== text) value.textContent = text;
}

function reset() {
  clearTimeout(timer);
  timer = 0;
  show(sample());
}

function expire() {
  const remaining = deadline - performance.now();
  if (remaining > 0) timer = setTimeout(expire, remaining);
  else reset();
}

function sync() {
  reset();
  badge.remove();
  if (enabled && surface && renderer) {
    label.textContent = renderer;
    surface.after(badge);
  }
}

export function recordFrame(canvas, backend, now) {
  if (surface !== canvas || renderer !== backend) {
    surface = canvas;
    renderer = backend;
    if (enabled) sync();
  }

  if (!enabled || !backend || document.hidden) return;
  const fps = sample(now);
  if (fps !== undefined) show(fps);
  deadline = performance.now() + idle;
  if (!timer) timer = setTimeout(expire, idle);
}

// Use the same exclusion margin as the relief ruler. Exported plans
// have no on-screen controls.
export function frameControls(canvas) {
  if (!enabled || surface !== canvas || !badge.isConnected) return [];
  const x = badge.offsetLeft,
    y = badge.offsetTop;

  return [[x - 16, x + badge.offsetWidth + 16, y - 16, y + badge.offsetHeight + 16]];
}

export function initFrameStats(key) {
  badge = document.createElement('div');
  badge.className = 'frameStats';
  value = document.createElement('strong');
  label = document.createElement('span');
  badge.append(value, label);
  const switches = document.querySelectorAll('[data-frame-stats]');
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
      surface?.dispatchEvent(new Event('atlas-stats'));
    });
  }

  document.addEventListener('visibilitychange', reset);
}
