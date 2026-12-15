// Each export runs independently in Chromium through the Playwright probe loader.
export function placeAction(button: HTMLButtonElement) {
  const list = button.closest('#libRows');
  if (!list || list.scrollWidth > list.clientWidth + 1) return false;
  const box = button.getBoundingClientRect();
  const area = list.getBoundingClientRect();
  if (box.top < area.top || box.bottom > area.bottom || box.height < 44) return false;
  const title = button.querySelector('b');
  if (!title || button.querySelector('button')) return false;
  const text = document.createRange();
  text.selectNodeContents(title);
  return [...text.getClientRects()].every(
    (r) =>
      r.left >= box.left &&
      r.right <= box.right &&
      r.bottom <= box.bottom &&
      r.top >= box.top &&
      title.contains(document.elementFromPoint(r.right - 2, r.y + r.height / 2)),
  );
}

export async function placeTarget([tier, x, z, name]: [number, number, number, string]) {
  const { project, paint } = await import('./src/map.js');
  const { atlasState: state, c, g } = await import('./src/ui.js');
  const [u, v] = project(x, z);
  const [n, a, b] = state.beacon ?? [];
  if (state.tier !== tier || n !== tier || a !== x || b !== z) return 'wrong beacon';
  if (Math.abs(u - c.clientWidth / 2) > 1 || Math.abs(v - c.clientHeight / 2) > 1) return 'off centre';
  if (state.bins.some((pin) => Math.hypot(pin.u - u, pin.v - v) < 31)) return 'marker overlaps ring';
  if (state.spots.some(([x, y]) => Math.hypot(x - u, y - v) < 32)) return 'step overlaps ring';
  const map = c.getBoundingClientRect();
  // Sample the actual selection ring on the displayed plan before asking for another paint.
  for (const angle of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const px = u + Math.cos(angle) * 18;
    const py = v + Math.sin(angle) * 18;
    if (document.elementFromPoint(map.left + px, map.top + py) !== c) return 'covered ring';
    const [red = 0, green = 0] = g.getImageData(px * devicePixelRatio, py * devicePixelRatio, 1, 1).data;
    if (red < 170 || green < 160) return 'missing ring';
  }

  // A label can be laid out successfully and still disappear beneath a later layer.
  const prior = Object.getOwnPropertyDescriptor(g, 'fillText');
  const original = g.fillText.bind(g);
  const labels: (() => boolean)[] = [];
  g.fillText = function (text, left, top, ...args) {
    original(text, left, top, ...args);
    if (text !== name) return;
    const half = Math.ceil(g.measureText(name).width / 2);
    const read = () =>
      g.getImageData(
        (left - half) * devicePixelRatio,
        (top - 8) * devicePixelRatio,
        2 * half * devicePixelRatio,
        16 * devicePixelRatio,
      ).data;
    const snapshot = read();
    labels.push(
      () =>
        [left - half, left, left + half].every((x) => document.elementFromPoint(map.left + x, map.top + top) === c) &&
        read().every((value, i) => value === snapshot[i]),
    );
  };
  try {
    paint(false);
  } finally {
    if (prior) Object.defineProperty(g, 'fillText', prior);
    else Reflect.deleteProperty(g, 'fillText');
  }
  if (labels.length !== 1) return 'label count ' + labels.length;
  return labels.every((visible) => visible()) ? '' : 'covered label';
}

// Removing a focused button and immediately focusing it again still interrupts
// keyboard navigation and assistive technologies on each incoming loot event.
export function keepsPlaceFocus(button: HTMLButtonElement) {
  let blurred = false;
  const markBlur = () => {
    blurred = true;
  };
  button.addEventListener('blur', markBlur);
  window.dispatchEvent(new Event('atlas-loot'));
  button.removeEventListener('blur', markBlur);
  return !blurred && document.activeElement === button;
}
