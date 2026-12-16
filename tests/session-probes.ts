import type { Profile } from '#atlas/storage';

export function controlBoxes(nodes: Element[]) {
  return nodes.map((el) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return {
      x,
      y,
      width,
      height,
      radius: style.borderTopLeftRadius,
      native: el.matches('select') && style.appearance !== 'none',
    };
  });
}

// A native scrollbar can paint over a rounded border even when the computed
// radius is correct. Measure the diagnostic magenta track in the actual pixels.
export async function panelTrack(panel: HTMLElement, png: string) {
  const image = new Image();
  image.src = 'data:image/png;base64,' + png;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext('2d');
  if (!context) throw Error('Missing canvas context');
  context.drawImage(image, 0, 0);
  const { width, height, data } = context.getImageData(0, 0, canvas.width, canvas.height);
  let top = height;
  let bottom = height;
  let right = width;
  for (let y = 0; y < height; y++) {
    for (let x = width - 24; x < width; x++) {
      const i = (y * width + x) * 4;
      if (data[i] !== 255 || data[i + 1] !== 0 || data[i + 2] !== 255) continue;
      top = Math.min(top, y);
      bottom = Math.min(bottom, height - y - 1);
      right = Math.min(right, width - x - 1);
    }
  }
  const style = getComputedStyle(panel);
  const radius = Math.min(parseFloat(style.borderTopRightRadius), parseFloat(style.borderBottomRightRadius));
  return { top, bottom, right, radius, height };
}

export const fitsWidth = (el: Element) => el.scrollWidth <= el.clientWidth;
export const tabIndex = (el: HTMLElement) => el.tabIndex;
export const panelScrolled = (selector: string) => (document.querySelector(selector)?.scrollTop ?? 0) > 0;
export const selectedTier = (el: HTMLSelectElement) => el.selectedIndex;
export const isOpen = (el: HTMLDetailsElement) => el.open;
export const linkURL = (el: HTMLAnchorElement) => el.href;
export const localValues = () => JSON.stringify(localStorage);
export const sessionValues = () => JSON.stringify(sessionStorage);
export const clearLocal = () => localStorage.clear();
export const hasOpener = () => window.opener !== null;
export const visit = (url: string) => location.assign(url);
export const sendLoot = () => window.dispatchEvent(new Event('atlas-loot'));
export const liveSnapshot = async () => (await import('./src/ui.js')).atlasState.live;
export async function waitForLiveHero(id: number) {
  const { atlasState } = await import('./src/ui.js');
  const until = performance.now() + 15_000;
  while (atlasState.live?.id !== id || atlasState.profile !== String(id)) {
    if (performance.now() >= until) throw Error('Live hero did not match ' + id);
    await new Promise<void>((resolve) => setTimeout(resolve, 25));
  }
}

export const backup = async () => (await import('./src/profiles.js')).backup();
export const settle = () =>
  new Promise<number>((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

export function openTab(url: string) {
  window.open(url, '_blank');
}

export async function damageSecondBuild() {
  const { shelfKey } = await import('./src/profiles.js');
  const rows: unknown = JSON.parse(localStorage.getItem(shelfKey) ?? 'null');
  if (!Array.isArray(rows) || rows.length !== 2) throw Error('Expected two saved builds');
  rows[1] = null;
  localStorage.setItem(shelfKey, JSON.stringify(rows));
}

export function damageRunName(key: string) {
  localStorage.setItem(key, '{');
}

export function seedNote([hero, note]: [number, string]) {
  localStorage.setItem('sid-live04.' + hero + '.notes', JSON.stringify([[1, 3, 4, note]]));
}

export function localTrails(ids: number[]) {
  return ids.map((id): unknown => {
    const trail = localStorage.getItem('sid-live04.' + id + '.trail');
    if (trail === null) throw Error('Missing local trail for hero ' + id);
    return JSON.parse(trail);
  });
}

export async function sessionTrail(id: number): Promise<unknown> {
  const { prefix } = await import('./src/ui.js');
  const trail = sessionStorage.getItem(prefix + 'sid-live04.' + id + '.trail');
  if (trail === null) throw Error('Missing session trail for hero ' + id);
  return JSON.parse(trail);
}

export async function spotsReady(count: number) {
  const { atlasState } = await import('./src/ui.js');
  return atlasState.spots.length === count;
}

export async function spotCenter(index: number) {
  const { atlasState } = await import('./src/ui.js');
  await new Promise<number>((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const spot = atlasState.spots.find((s) => s[2] === index);
  const map = document.querySelector('#map');
  if (!spot || !map) throw Error('Missing route step ' + index);
  const [x, y] = spot;
  const rect = map.getBoundingClientRect();
  return [rect.left + x, rect.top + y];
}

// Wait for the displayed terrain, then sample it again after two animation frames.
// Accelerated rendering presents the floor behind the overlay in a separate canvas.
export async function floorSample(canvas?: HTMLCanvasElement) {
  const c = canvas ?? document.querySelector('#terrain');
  if (!(c instanceof HTMLCanvasElement)) throw Error('Missing terrain canvas');
  if (!canvas && c.width <= 300) return false;
  if (canvas) await new Promise<number>((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const { width: w, height: h } = c;
  const layer = document.getElementById('reliefGround');
  const surface = layer ? document.createElement('canvas') : c;
  if (layer) {
    surface.width = w;
    surface.height = h;
  }
  const ctx = surface.getContext('2d');
  if (!ctx) throw Error('Missing 2D context');
  if (layer) {
    if (!(layer instanceof HTMLCanvasElement)) throw Error('Invalid ground layer');
    ctx.drawImage(layer, 0, 0, w, h);
  }
  const pixels = ctx.getImageData(0, 0, w, h).data;
  if (!canvas) return pixels.some((v) => v !== 0);
  const box = c.getBoundingClientRect();
  for (let y = Math.ceil((90 * h) / c.clientHeight); y < h - 60; y += 3) {
    for (let x = 60; x < w - 95; x += 3) {
      const i = 4 * (y * w + x) + 3;
      const red = pixels[i - 3];
      if (
        red !== undefined &&
        red > 150 &&
        pixels[i] === 255 &&
        pixels[i + 12] &&
        pixels[i - 12] &&
        pixels[i - 12 * w] &&
        pixels[i + 12 * w]
      )
        return [box.left + 1 + (x * c.clientWidth) / w, box.top + 1 + (y * c.clientHeight) / h];
    }
  }
  return null;
}

export async function storageProblems() {
  const { read, prefix } = await import('./src/storage.js');
  const { atlasState } = await import('./src/ui.js');
  const { emptyConfig } = await import('./src/config.js');
  const problems: string[][] = [];
  type Case = { [K in keyof Profile]: [K, Profile[K], unknown, unknown] }[keyof Profile];
  const cases: Case[] = [
    ['notes', [], [0, 1, 2, 'private'], [0, 1, 2, false]],
    ['trail', [], [0, 1, 2], [0, 1]],
    ['gear', [], 'ring_avallor', 'not_an_item'],
    ['collected', [], 'ring_avallor', 42],
    ['pins', [], 't/hardy', 'invalid'],
    ['goals', [], 'hardy', null],
    ['wishes', [], 'stone_listener', 'unknown'],
    ['order', [], atlasState.plan, [[0]]],
    ['outcomes', {}, { '1_6': 'ring' }, { '1_6': 'invalid' }],
    ['done', {}, { '1_0': true }, { '1_0': 'yes' }],
    ['targets', {}, { health: 2 }, { health: -1 }],
    ['archive', {}, { diary: 1 }, { diary: 50 }],
    ['count-hardy', 0, 10, 500],
    ['config', emptyConfig(), { ...emptyConfig(), floor: 2 }, { floor: 2 }],
  ];
  for (const [key, fallback, one, bad] of cases) {
    const name = prefix + 'sid-live04.' + atlasState.profile + '.' + key;
    const value = (x: unknown) => (Array.isArray(fallback) && key !== 'order' ? [x] : x);
    const samples: [string, unknown][] = [
      ['{', fallback],
      ['"wrong shape"', fallback],
      [JSON.stringify(value(bad)), fallback],
      [JSON.stringify(value(one)), value(one)],
    ];
    for (const [raw, expected] of samples) {
      localStorage.setItem(name, raw);
      const actual = read(key, fallback);
      if (JSON.stringify(actual) !== JSON.stringify(expected)) problems.push([key, raw]);
      if (localStorage.getItem(name) !== raw) problems.push([key, 'rewritten']);
    }
  }
  return problems;
}

export async function noteState() {
  const { atlasState } = await import('./src/ui.js');
  const { read } = await import('./src/storage.js');
  return { visible: atlasState.notes, saved: read('notes', []) };
}

export function failNextWrite(suffix: string) {
  const write = Object.getOwnPropertyDescriptors(Storage.prototype).setItem.value;
  if (!write) throw Error('Missing storage method');
  Storage.prototype.setItem = function (key, value) {
    if (key.endsWith(suffix)) {
      Storage.prototype.setItem = write;
      throw new DOMException('Test quota', 'QuotaExceededError');
    }
    write.call(this, key, value);
  };
}

// The test server answers /state but holds this synchronous request so
// the renderer cannot process the response or the poll timer during a frame.
export function stallNextState() {
  const request = window.fetch;
  window.fetch = (input, init) => {
    const reply = request(input, init);
    if (typeof input === 'string' && input.startsWith('./state')) {
      window.fetch = request;
      const frame = new XMLHttpRequest();
      frame.open('GET', './frame-delay', false);
      frame.send();
    }
    return reply;
  };
}
