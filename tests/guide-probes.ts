import type { navigation as createNavigation } from './src/walk.js';

// Each function runs independently inside the page via the Playwright loader.
export function connected(el: Element) {
  return el.isConnected;
}

export function fits(list: Element) {
  return list.scrollWidth <= list.clientWidth + 1;
}

export function scrollTop(el: Element) {
  return el.scrollTop;
}

export function focused(el: Element) {
  return el === document.activeElement;
}

export function expanded(details: HTMLDetailsElement) {
  return details.open;
}

export function validInput(input: HTMLInputElement) {
  return input.validity.valid;
}

export function clickButton(button: HTMLButtonElement) {
  return button.click();
}

export function removeElement(el: Element) {
  return el.remove();
}

export function fontsReady() {
  return document.fonts.ready;
}

export function headerWidth(el: Element) {
  return el.scrollWidth <= innerWidth;
}

export function rectangles(tabs: Element[]) {
  return tabs.map((el) => el.getBoundingClientRect());
}

export function dialogSpacing(panel: HTMLElement, selector: string) {
  // clientWidth excludes a classic scrollbar. Overlay scrollbars sit inside this edge.
  const edge = panel.getBoundingClientRect().left + panel.clientLeft + panel.clientWidth;
  const items = [...panel.querySelectorAll(selector)].filter((el) => el.clientWidth);
  return {
    gap: items.length ? Math.min(...items.map((el) => edge - el.getBoundingClientRect().right)) : null,
    scrollbar: panel.offsetWidth - panel.clientWidth,
    scrolls: panel.scrollHeight > panel.clientHeight,
    overflow: panel.scrollWidth - panel.clientWidth,
  };
}

export function ariaLabels(rows: Element[]) {
  return rows.map((b) => b.getAttribute('aria-label'));
}

export function dispatchLoot() {
  return window.dispatchEvent(new Event('atlas-loot'));
}

export function firstResult(row: Element) {
  return row === document.querySelector('#libRows article');
}

export function collectionAction(button: Element) {
  const r = button.getBoundingClientRect();
  const list = button.closest('#libRows')?.getBoundingClientRect();
  if (!list) return false;
  return (
    r.top >= list.top &&
    r.bottom <= list.bottom &&
    r.height >= 36 &&
    document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === button
  );
}

export function searchAction(button: Element) {
  const box = button.getBoundingClientRect();
  const list = document.querySelector('#libRows');
  if (!list) return false;
  const area = list.getBoundingClientRect();
  return (
    box.top >= area.top &&
    box.bottom <= area.bottom &&
    box.width >= 36 &&
    box.height >= 36 &&
    list.scrollWidth <= list.clientWidth &&
    document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) === button
  );
}

export function stockLayout(stock: Element) {
  const rect = stock.getBoundingClientRect();
  const action = stock.parentElement?.querySelector('button')?.getBoundingClientRect();
  if (!action) return false;
  return rect.top >= action.bottom && rect.right >= action.right - 1;
}

export function tabTarget(el: Element) {
  const r = el.getBoundingClientRect();
  return r.width >= 40 && r.height >= 40 && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el;
}

export function attributeLabels(labels: Element[]) {
  return (
    labels.length === 5 &&
    labels.every((el) => {
      const text = document.createRange();
      text.selectNodeContents(el);
      return text.getClientRects().length === 1 && el.scrollWidth <= el.clientWidth + 1;
    })
  );
}

export function bookLayout(els: Element[]) {
  return els.every((el) => {
    const title = el.querySelector('.row');
    return !!title && parseFloat(getComputedStyle(title).borderBottomWidth) > 0 && el.scrollWidth <= el.clientWidth + 1;
  });
}

export function skillLayout(els: Element[]) {
  return els.every(
    (el) =>
      el.scrollWidth <= el.clientWidth + 1 &&
      [...el.querySelectorAll('button, select')].every(
        (c) =>
          c instanceof HTMLElement &&
          c.offsetHeight >= 40 &&
          c.getBoundingClientRect().right <= el.getBoundingClientRect().right,
      ),
  );
}

export function calculatorLayout(body: Element) {
  return [body, ...body.querySelectorAll('.stat, .armorComparison, .buildTools, .settings')].every(
    (el) => el.scrollWidth <= el.clientWidth + 1,
  );
}

export function helpTopic(el: Element) {
  const r = el.getBoundingClientRect();
  return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
}

export function awaitClose(el: HTMLElement) {
  el.dataset.awaitClose = 'true';
  el.addEventListener('close', () => delete el.dataset.awaitClose, { once: true });
}

export async function headerControls(header: Element, size: [number, number]) {
  await new Promise<number>((r) => requestAnimationFrame(r));
  if (innerWidth !== size[0] || innerHeight !== size[1]) return false;
  return [...header.querySelectorAll('select, button')].every((e) => {
    const r = e.getBoundingClientRect();
    return (
      r.width >= 32 &&
      r.left >= 0 &&
      r.right <= innerWidth + 0.1 &&
      e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
    );
  });
}

export function noteActions(row: Element) {
  const a = row.querySelector('.noteMap')?.getBoundingClientRect();
  const b = row.querySelector('[data-entry]')?.getBoundingClientRect();
  return (
    !!(a && b) &&
    Math.abs(a.top - b.top) < 1 &&
    b.left - a.right >= 4 &&
    b.left - a.right <= 12 &&
    a.height >= 40 &&
    b.height >= 40 &&
    row.scrollWidth <= row.clientWidth + 1
  );
}

export function collapsedActions(stage: Element) {
  const box = stage.querySelector('.stageMap')?.getBoundingClientRect();
  const summary = stage.querySelector('summary')?.getBoundingClientRect();
  return (
    !!(box && summary) &&
    stage.scrollWidth <= stage.clientWidth + 1 &&
    box.left >= summary.right &&
    box.height >= 40 &&
    box.right <= innerWidth
  );
}

export function expandedActions(stage: Element) {
  const link = stage.querySelector('.stageMap'),
    box = link?.getBoundingClientRect();
  const summary = stage.querySelector('summary')?.getBoundingClientRect();
  const mark = stage.querySelector('.stageMark')?.getBoundingClientRect();
  return (
    !!(box && summary && mark && link) &&
    stage.scrollWidth <= stage.clientWidth + 1 &&
    box.top >= summary.bottom &&
    mark.top === box.top &&
    mark.left - box.right >= 4 &&
    mark.left - box.right <= 12 &&
    mark.right <= innerWidth &&
    mark.height >= 40 &&
    box.height >= 40 &&
    box.right <= innerWidth &&
    document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === link
  );
}

export async function destination([tier, number, title, x, z]: [number, number, string, number, number]) {
  const { project } = await import('./src/map.js');
  const [u, v] = project(x, z),
    map = document.querySelector('#map');
  const lab = document.querySelector('#lab');
  const select = document.querySelector('#tier');
  return (
    !!map &&
    lab instanceof HTMLDialogElement &&
    !lab.open &&
    select instanceof HTMLSelectElement &&
    select.selectedIndex === tier &&
    document.querySelector('#brief')?.textContent === title &&
    document.querySelector('#steps [aria-current=step] span')?.textContent === String(number) &&
    !document.querySelector('#steps input:checked') &&
    Math.abs(u - map.clientWidth / 2) < 1 &&
    Math.abs(v - map.clientHeight / 2) < 1
  );
}

export async function versionLabels(el: Element) {
  const { translate } = await import('./src/language.js');
  const labels = Array.from(el.querySelectorAll('span'), (n) => n.textContent);
  const bounds = el.getBoundingClientRect();
  return (
    labels[0] === translate('Map') && labels[1] === translate('Game') && bounds.left >= 0 && bounds.right <= innerWidth
  );
}

export async function ropeHints() {
  const { poi, pointInfo } = await import('./src/catalog.js');
  const { translate } = await import('./src/language.js');
  const card = (id: number, hidden = false) => {
    const row = poi[3]?.find((r) => r[9] === id);
    if (!row) throw Error('Missing rope ' + id);
    return pointInfo(3, row, hidden).hint;
  };
  const rope = translate('In a new run, the rope is already attached here.');
  return [548531, 303052].every((id) => card(id).includes(rope) && !card(id, true)) && !card(564304).includes(rope);
}

export async function routeTerms() {
  const { originalRoutes } = await import('./src/ui.js');
  return Array.from(document.querySelectorAll('.stage')).every((section) => {
    const [tier, step] = section.getAttribute('data-stage')?.split('_').map(Number) ?? [];
    if (tier === undefined || step === undefined) return false;
    const p = section.querySelector('details > p');
    return (
      !!p &&
      p.textContent === originalRoutes[tier]?.[step]?.[4] &&
      p.querySelector('strong[data-term]') &&
      !p.querySelector('strong strong')
    );
  });
}

export function readStorage(key: string) {
  return localStorage.getItem(key);
}

export function versionStored([key, v]: [string, string]) {
  return localStorage.getItem(key) === v;
}

export function seedVersions(key: string) {
  localStorage.setItem(key, '0.26.1');
  localStorage.setItem('dargroth:/elsewhere/:seenVersion', '0.26.1');
}

export function elsewhereVersion() {
  return localStorage.getItem('dargroth:/elsewhere/:seenVersion');
}

export function oldCache(scope: string) {
  return caches.open('dargroth:' + scope + ':49');
}

export function oldVersion(key: string) {
  return localStorage.setItem(key, '0.26.14');
}

export function removeClosedBy(d: Element) {
  return d.removeAttribute('closedby');
}

export function noStorage() {
  Object.defineProperty(window, 'localStorage', {
    get() {
      throw new DOMException('disabled', 'SecurityError');
    },
  });
}

export function noClosedBy() {
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'closedBy');
}

export function dialogLayout(el: Element) {
  const box = el.getBoundingClientRect();
  const close = el.querySelector('#closeChanges');
  if (!close) return false;
  const button = close.getBoundingClientRect();
  const body = el.querySelector('.dialogBody');
  if (!body) return false;
  body.scrollTop = body.scrollHeight;
  const style = getComputedStyle(el);
  const corners = [
    style.borderTopLeftRadius,
    style.borderTopRightRadius,
    style.borderBottomLeftRadius,
    style.borderBottomRightRadius,
  ];
  return (
    corners.every((c) => parseFloat(c) > 0) &&
    style.overflow === 'hidden' &&
    body.scrollTop > 0 &&
    body.getBoundingClientRect().bottom < box.bottom - 5 &&
    button.top === close.getBoundingClientRect().top &&
    button.width >= 40 &&
    button.width === button.height &&
    box.left >= 0 &&
    box.right <= innerWidth &&
    box.top >= 0 &&
    box.bottom <= innerHeight &&
    el.scrollWidth <= el.clientWidth + 1 &&
    button.bottom <= innerHeight
  );
}

export function runState() {
  const state: Record<string, string> = {};
  for (const k of Object.keys(localStorage)) {
    if (!k.includes('sid-live04.') && !k.includes('atlas.active.')) continue;
    const value = localStorage.getItem(k);
    if (value !== null) state[k] = value;
  }
  return state;
}

export function denyWrites(scope: 'tracker' | 'calculator' | 'runs' | 'all') {
  const write = Object.getOwnPropertyDescriptors(Storage.prototype).setItem.value;
  if (!write) throw Error('Storage.setItem unavailable');
  Storage.prototype.setItem = function (key, value) {
    if (scope === 'all') throw Error('full');
    if (scope === 'tracker' && /\.(pins|wishes|goals|count-hardy|targets|order)$/.test(key))
      throw new DOMException('Quota', 'QuotaExceededError');
    if (scope === 'calculator' && key.endsWith('.config')) throw new DOMException('full', 'QuotaExceededError');
    if (scope === 'runs' && key.includes('atlas.active.')) throw new DOMException('Test quota', 'QuotaExceededError');
    write.call(this, key, value);
  };
  if (scope === 'runs')
    Object.defineProperty(window, 'restoreRunStorage', {
      configurable: true,
      value: () => {
        Storage.prototype.setItem = write;
      },
    });
}

export function restoreStorage() {
  if (!('restoreRunStorage' in window) || typeof window.restoreRunStorage !== 'function')
    throw Error('Missing storage hook');
  window.restoreRunStorage();
  Reflect.deleteProperty(window, 'restoreRunStorage');
}

export async function captions(canvas: HTMLCanvasElement) {
  const { paint } = await import('./src/map.js');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw Error('Missing canvas');
  const boxes: [number, number, number, number][] = [];
  const rings: [number, number, number][] = [];
  const arc = ctx.arc.bind(ctx);
  ctx.arc = function (x, y, radius, ...rest) {
    if (radius === 18 && Math.abs(rest[1] - Math.PI * 2) < 1e-8) rings.push([x, y, radius]);
    return arc(x, y, radius, ...rest);
  };
  const original = ctx.roundRect.bind(ctx);
  ctx.roundRect = function (x, y, w, h, ...rest) {
    boxes.push([x, y, x + w, y + h]);
    return original(x, y, w, h, ...rest);
  };
  try {
    paint(false);
  } finally {
    Reflect.deleteProperty(ctx, 'roundRect');
    Reflect.deleteProperty(ctx, 'arc');
  }
  const nav = document.querySelector('nav')?.getBoundingClientRect();
  if (!nav) throw Error('Missing navigation');
  const map = canvas.getBoundingClientRect();
  const covered = boxes.filter(
    ([x, y, r, b]) =>
      x + map.left < nav.right && r + map.left > nav.left && y + map.top < nav.bottom && b + map.top > nav.top,
  );
  const overlaps = boxes.filter(([l, t, r, b]) =>
    rings.some(([x, y, radius]) => Math.hypot(Math.max(0, l - x, x - r), Math.max(0, t - y, y - b)) < radius + 2),
  );
  return { count: boxes.length, covered, rings, overlaps };
}

// Sample across the left edge of the selection on a pale floor. Include
// the outline and antialiasing at the actual backing-store resolution.
export function ringContrast(canvas: HTMLCanvasElement, [x, y, radius]: [number, number, number]) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw Error('Missing canvas');
  const rect = canvas.getBoundingClientRect();
  const scale = canvas.width / rect.width;
  const line = ctx.getImageData(
    Math.floor((x - radius - 3) * scale),
    Math.floor((y * canvas.height) / rect.height),
    Math.ceil(6 * scale),
    1,
  );
  const levels: number[] = [];
  for (let i = 0; i < line.data.length; i += 4) {
    const values = Array.from(line.data.slice(i, i + 3));
    levels.push(
      values.reduce((sum, value, channel) => {
        const f = value / 255;
        const linear = f <= 0.04045 ? f / 12.92 : ((f + 0.055) / 1.055) ** 2.4;
        return sum + linear * (channel === 0 ? 0.2126 : channel === 1 ? 0.7152 : 0.0722);
      }, 0.05),
    );
  }
  return Math.max(...levels) / Math.min(...levels);
}

export function contrast(el: Element, pseudo?: '::placeholder') {
  const css = getComputedStyle(el);
  const rgb = (s: string) => {
    const channels = s.match(/[0-9.]+/g);
    if (!channels || channels.length < 3) throw Error('Invalid colour ' + s);
    return channels.map(Number);
  };
  const lum = (color: number[]) =>
    color.slice(0, 3).reduce((sum, v, i) => {
      const f = v / 255;
      const linear = f <= 0.04045 ? f / 12.92 : ((f + 0.055) / 1.055) ** 2.4;
      return sum + linear * (i === 0 ? 0.2126 : i === 1 ? 0.7152 : 0.0722);
    }, 0.05);
  const foreground = pseudo ? getComputedStyle(el, pseudo) : css;
  if (pseudo && foreground.opacity !== '1') throw Error('Expected opaque placeholder text');
  const fg = rgb(foreground.color),
    bg = rgb(css.backgroundColor),
    a = bg[3] ?? 1;
  const backdrop = (floor: number) => lum(bg.map((v) => v * a + floor * (1 - a)));
  return Math.max(1, lum(fg) / backdrop(255), backdrop(0) / lum(fg));
}

export function explorerCard(card: Element) {
  const body = card.querySelector('#exBody'),
    item = body?.querySelector('.inventoryItem');
  const issues = [];
  const camera = document.querySelector('.cameraRow');
  if (!body || !item || !camera) throw Error('Missing explorer controls');
  if (camera.scrollWidth > camera.clientWidth + 1)
    issues.push(['camera controls overflow', camera.scrollWidth, camera.clientWidth]);
  for (const button of camera.querySelectorAll('button')) {
    if (button.scrollWidth > button.clientWidth + 1) issues.push(['clipped camera label', button.id]);
  }
  item.scrollIntoView({ block: 'center' });
  const row = item.getBoundingClientRect(),
    viewport = body.getBoundingClientRect();
  if (row.height < 1 || row.top < viewport.top - 1 || row.bottom > viewport.bottom + 1)
    issues.push(['clipped row', row.height, viewport.height]);
  if (card.scrollWidth > card.clientWidth + 1 || body.scrollWidth > body.clientWidth + 1)
    issues.push('horizontal scrolling');
  for (const el of card.querySelectorAll('.exLine button')) {
    if (!(el instanceof HTMLElement)) throw Error('Invalid action');
    if (!el.offsetWidth) continue;
    const b = el.getBoundingClientRect();
    if (
      el.scrollWidth > el.clientWidth + 1 ||
      el.scrollHeight > el.clientHeight + 1 ||
      !el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))
    )
      issues.push(el.id);
  }
  const scene = document.querySelector('#exScene')?.getBoundingClientRect();
  if (!scene) throw Error('Missing scene');
  if (card.contains(document.elementFromPoint(scene.x + scene.width / 2, scene.y + scene.height / 2)))
    issues.push('center covered');
  return issues;
}

export function disableCanvas() {
  const canvas = document.querySelector('#exScene');
  if (!(canvas instanceof HTMLCanvasElement)) throw Error('Missing scene');
  canvas.getContext = () => null;
}

export function fallbackIssues(status: Element) {
  const find = (id: string) => {
    const el = document.querySelector(id);
    if (!el) throw Error('Missing ' + id);
    return el;
  };
  const rect = (id: string) => find(id).getBoundingClientRect();
  const s = status.getBoundingClientRect(),
    card = rect('#exCard');
  const issues = [];
  if (
    !s.width ||
    s.left < 0 ||
    s.right > innerWidth ||
    s.top < 0 ||
    s.bottom > innerHeight ||
    (s.right > card.left && s.left < card.right && s.bottom > card.top && s.top < card.bottom)
  )
    issues.push('3D message obscured');
  if (rect('#exMini').width || rect('#exVisit').width || rect('.cameraRow').width) issues.push('unavailable controls');
  for (const id of ['#exPlan', '#exExit', '#exLocate']) {
    const b = rect(id);
    if (!find(id).contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))) issues.push(id);
  }
  return issues;
}

export async function routeLabels() {
  const { paint } = await import('./src/map.js');
  const { atlasState, g } = await import('./src/ui.js');
  const prior = Object.getOwnPropertyDescriptor(g, 'fillText');
  const original = g.fillText.bind(g);
  const marks: { text: number; read: () => Uint8ClampedArray; snapshot: Uint8ClampedArray }[] = [];
  g.fillText = function (text, x, y, ...args) {
    original(text, x, y, ...args);
    if ((typeof text === 'number' || /^[1-9][0-9]*$/.test(text)) && this.font.includes('12px')) {
      const point = this.getTransform().transformPoint(new DOMPoint(x, y));
      const read = () => this.getImageData(Math.floor(point.x) - 7, Math.floor(point.y) - 7, 14, 14).data;
      marks.push({ text: Number(text), read, snapshot: read() });
    }
  };
  try {
    paint(false);
  } finally {
    if (prior) Object.defineProperty(g, 'fillText', prior);
    else Reflect.deleteProperty(g, 'fillText');
  }
  const covered = marks.filter(({ read, snapshot }) => read().some((v, i) => v !== snapshot[i]));
  return {
    expected: atlasState.spots.map((s) => s[2] + 1),
    labels: marks.map((m) => m.text),
    covered: covered.map((m) => m.text),
  };
}

export function mapResized() {
  return document.querySelector('#map')?.clientWidth === innerWidth;
}

export function settledFrame() {
  return new Promise<number>((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
}

export async function routePositions() {
  const { paint } = await import('./src/map.js');
  const { atlasState } = await import('./src/ui.js');
  paint(false);
  const box = document.querySelector('nav')?.getBoundingClientRect();
  const map = document.querySelector('#map')?.getBoundingClientRect();
  if (!box || !map) throw Error('Missing map controls');
  const overlap = atlasState.spots.filter(([x, y, i]) => {
    const r = i === atlasState.step ? 18 : 13;
    return (
      x + map.left + r > box.left &&
      y + map.top + r > box.top &&
      x + map.left - r < box.right &&
      y + map.top - r < box.bottom
    );
  });
  return { steps: atlasState.spots.map((s) => s[2]), covered: overlap.map((s) => s[2] + 1) };
}

export function emptyNavigation(navigation: typeof createNavigation) {
  return navigation({ xyz: [], faces: [], floorCount: 0 });
}

// A unit stranded on the next line looks like the start of a new label.
export function heightUnitsFit(headings: HTMLElement[]) {
  for (const heading of headings) {
    const text = heading.textContent ?? '';
    const match = /[+−]\d+\.\d\s\S+$/.exec(text);
    if (!match) continue;
    const node = heading.firstChild;
    if (!(node instanceof Text)) return false;
    const range = document.createRange();
    range.setStart(node, match.index);
    range.setEnd(node, text.length);
    if (range.getClientRects().length > 1) return false;
  }
  return true;
}

export function separatorsFit(labels: HTMLElement[]) {
  const range = document.createRange();
  return labels.every((el) => {
    const text = el.firstChild;
    if (!(text instanceof Text)) return false;
    for (const part of text.data.matchAll(/\S\s·/g)) {
      range.setStart(text, part.index);
      range.setEnd(text, part.index + part[0].length);
      if (range.getClientRects().length > 1) return false;
    }
    return true;
  });
}
