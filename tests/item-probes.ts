// Each export runs independently in the page via Playwright.
export function alignedArmor(cards: HTMLElement[]) {
  const rows = new Map<number, [number, number, number]>();
  for (const card of cards) {
    const name = card.querySelector('b');
    const info = card.querySelector('div')?.getBoundingClientRect();
    const buttons = Array.from(card.querySelectorAll('button'), (x) => x.getBoundingClientRect());
    const rect = card.getBoundingClientRect();
    const [first, second] = buttons;
    if (
      !name ||
      !info ||
      !first ||
      !second ||
      buttons.length !== 2 ||
      name.getBoundingClientRect().bottom > info.top ||
      first.top < info.bottom ||
      first.top !== second.top ||
      first.right > second.left ||
      second.right > rect.right ||
      card.scrollWidth > card.clientWidth + 1
    )
      return false;
    if (!name.querySelector('img') && getComputedStyle(name, '::before').content === 'none') return false;
    const row = rows.get(rect.top);
    if (
      row &&
      (Math.abs(row[0] - info.top) > 1 || Math.abs(row[1] - first.top) > 1 || Math.abs(row[2] - second.bottom) > 1)
    )
      return false;
    rows.set(rect.top, [info.top, first.top, second.bottom]);
  }
  return cards.length > 0;
}

export function itemCards(list: Element) {
  return [...list.children];
}

export function restoredCards(list: Element, cards: Element[]) {
  const current = list.querySelectorAll(':scope > .subCard[data-item]');
  return {
    same: cards.length === list.children.length && cards.every((card, i) => list.children[i] === card),
    count: current.length,
    first: current[0]?.getAttribute('data-item'),
  };
}

export async function simulateInventory(id: string | null) {
  const { atlasState } = await import('./src/ui.js');
  atlasState.live = id
    ? {
        live: true,
        id: 1,
        tier: atlasState.tier,
        frame: 1,
        x: 0,
        y: 0,
        z: 0,
        dx: 0,
        dz: 1,
        point: [0, 0],
        hp: 100,
        maxHp: 100,
        sp: 20,
        maxSp: 20,
        kills: 0,
        secrets: 0,
        total: 0,
        locks: 0,
        artifacts: 0,
        events: null,
        quest: { items: [id] },
      }
    : null;
  window.dispatchEvent(new Event('live-update'));
}

export function firstItemIds(rows: HTMLElement[]) {
  return rows.slice(0, 16).map((row) => row.dataset.want);
}

export function scrollList(node: Element, top: number) {
  node.scrollTop = top;
}

export function cardIsCurrent(card: Element) {
  return document.querySelector('#labBody')?.contains(card);
}

export function scrollOffset(node: Element) {
  return node.scrollTop;
}

export function focusedGear() {
  return document.activeElement?.getAttribute('data-gear');
}

export function catalogIds(cards: HTMLElement[]) {
  return cards.map((card) => card.dataset.item);
}

export function catalogOverflows() {
  const nodes = document.querySelectorAll<HTMLElement>(
    '#labBody,.itemGrid,.itemFilters,.itemGrid .subCard,.itemGrid button',
  );
  return [...nodes]
    .filter((e) => e.scrollWidth > e.clientWidth + 1)
    .map((e) => [e.className, e.dataset.item, e.clientWidth, e.scrollWidth]);
}

export function armorColumns(cards: Element[]) {
  return new Set(cards.map((c) => c.getBoundingClientRect().left)).size;
}

export function rawEnhancements(stats: Element[]) {
  return stats.some((s) => s.textContent?.includes('Buff_'));
}

export function readableListTitle(row: Element) {
  const title = row.querySelector('label')?.getBoundingClientRect();
  if (!title) return false;
  const buttons = [...row.querySelectorAll('button')].map((b) => b.getBoundingClientRect());
  return (
    row.scrollWidth <= row.clientWidth + 1 &&
    title.width >= 180 &&
    (innerWidth > 500 || buttons.every((b) => b.top >= title.bottom))
  );
}

// Clipped controls are defects. Intentional ellipses and Cyrillic in the English
// view are reported separately so the reviewer can inspect the text.
export function reviewUI(state: string) {
  const root = document.querySelector('#explorer[open]') || document.querySelector('dialog[open]') || document.body;
  const issues = new Set<string>(),
    clips = new Set<string>(),
    strings = new Set<string>();
  if (document.documentElement.scrollWidth > innerWidth + 1) issues.add('page width');
  if (root.scrollWidth > root.clientWidth + 1) issues.add(root.id + ' width');
  const collect = (s: string | null) => {
    if (s && /\p{Script=Cyrillic}/u.test(s)) strings.add(s.trim().slice(0, 120));
  };
  if (document.documentElement.lang === 'en') {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const n = walker.currentNode;
      if (n.parentElement?.getClientRects().length) collect(n.nodeValue);
    }
    for (const el of root.querySelectorAll('[title],[placeholder],[aria-label]')) {
      if (!el.getClientRects().length) continue;
      for (const key of ['title', 'placeholder', 'aria-label']) collect(el.getAttribute(key));
    }
  }
  for (const el of root.querySelectorAll<HTMLElement>('button,summary,#toLive,#connectLive')) {
    if (!el.clientWidth) continue;
    if (el.scrollWidth > el.clientWidth + 2 || el.scrollHeight > el.clientHeight + 2) {
      const key = (el.id || el.className || el.tagName) + ': ' + el.innerText.slice(0, 40);
      if (getComputedStyle(el).textOverflow === 'ellipsis') clips.add(key);
      else issues.add(key);
    }
  }
  return { state, root: root.id || 'map', issues: [...issues], clips: [...clips], ru: [...strings] };
}

// The worker sends a quick preview first. Only a detailed bitmap for this
// specific tier is ready to capture.
export function watchFloorWorker() {
  const state = Object.assign(window, { detailTier: -1 });
  window.Worker = class extends Worker {
    tier = -1;
    constructor(url: URL | string, options?: WorkerOptions) {
      super(url, options);
      if (String(url).endsWith('/floor-worker.js'))
        this.addEventListener('message', ({ data }: MessageEvent<unknown>) => {
          if (data && typeof data === 'object' && 'image' in data && data.image && !('preview' in data && data.preview))
            state.detailTier = this.tier;
        });
    }
    override postMessage(msg: unknown, options?: Transferable[] | StructuredSerializeOptions) {
      if (msg && typeof msg === 'object' && 'source' in msg) {
        const { source } = msg;
        if (source && typeof source === 'object' && 'tier' in source && typeof source.tier === 'number')
          this.tier = source.tier;
      }
      if (Array.isArray(options)) super.postMessage(msg, options);
      else super.postMessage(msg, options);
    }
  };
}

export function detailReady(tier: number) {
  return 'detailTier' in window && window.detailTier === tier;
}

export function currentTier(el: HTMLSelectElement) {
  return el.selectedIndex;
}

export async function settleFrame() {
  await document.fonts.ready;
  await new Promise<number>((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

export function versionStamp(el: Element, value: string | null) {
  el.textContent = value;
}

export function visualLayout(root: Element, selector: string) {
  type Control = HTMLButtonElement | HTMLSelectElement;
  const controls = [
    ...root.querySelectorAll<Control>(
      '.mapTools :is(button,select), .sceneTop button, .cameraBar button, #pairBar :is(button,select)',
    ),
  ].filter((e) => e.offsetWidth);
  const map = root.querySelector(selector)?.getBoundingClientRect();
  if (!map) throw Error('Missing map canvas ' + selector);
  const problems: string[] = [],
    label = (e: Control) => e.id || e.innerText;
  if (!map.width || !map.height) problems.push('empty map');
  controls.forEach((item, i) => {
    const box = item.getBoundingClientRect();
    if (box.left < -0.5 || box.top < -0.5 || box.right > innerWidth + 0.5 || box.bottom > innerHeight + 0.5)
      problems.push('outside viewport ' + label(item));
    if (box.bottom > map.top + 0.5 && box.top < map.bottom - 0.5) problems.push('over canvas ' + label(item));
    if (!item.disabled && !item.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)))
      problems.push('covered ' + label(item));
    for (const prev of controls.slice(0, i)) {
      const r = prev.getBoundingClientRect();
      if (
        Math.min(box.right, r.right) - Math.max(box.left, r.left) > 1 &&
        Math.min(box.bottom, r.bottom) - Math.max(box.top, r.top) > 1
      )
        problems.push('overlap ' + label(prev) + '/' + label(item));
    }
  });
  return { controls: controls.length, problems, size: [map.width, map.height] };
}

// Compare the primary action across neighbors, including mixed availability of icons and locations.
export function alignedActions(cards: HTMLElement[]) {
  const actions = new Map<number, number>();
  for (const card of cards) {
    const primary = card.querySelector('[data-want]');
    if (!primary) continue;
    const x = card.getBoundingClientRect();
    const a = primary.getBoundingClientRect();
    const second = card.querySelector('.itemMap')?.getBoundingClientRect();
    const y = actions.get(x.top);
    if (y !== undefined && Math.abs(y - a.top) > 1) return false;
    if (second && (Math.abs(second.top - a.top) > 1 || a.right > second.left)) return false;
    if (a.bottom > x.bottom || a.height < 36) return false;
    actions.set(x.top, a.top);
  }
  return actions.size > 0;
}

export function pointActionsFit() {
  const info = document.querySelector<HTMLElement>('#info');
  const bar = info?.querySelector<HTMLElement>('.objectsBar');
  if (!bar || !info || info.scrollWidth > info.clientWidth || bar.scrollWidth > bar.clientWidth) return false;
  const back = info.querySelector('.itemReturn');
  if (!back) return false;
  const bounds = back.getBoundingClientRect();
  const hit = document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  if (!back.contains(hit)) return false;
  const controls = [...bar.querySelectorAll('button'), back];
  return controls.every(
    (button) => button.scrollWidth <= button.clientWidth && button.scrollHeight <= button.clientHeight,
  );
}

export async function itemTargetVisible() {
  const { atlasState, c } = await import('./src/ui.js');
  const { project } = await import('./src/map.js');
  const row = atlasState.inspected;
  if (!row) return false;
  const [x, y] = project(row[1], row[2]);
  const box = c.getBoundingClientRect();
  // Check both the centre and the 18 px selection ring against the actual overlays.
  for (const offset of [-18, 0, 18]) {
    if (document.elementFromPoint(box.left + x + offset, box.top + y) !== c) return false;
    if (document.elementFromPoint(box.left + x, box.top + y + offset) !== c) return false;
  }
  return ['plus', 'minus'].every((id) => {
    const button = document.getElementById(id);
    if (!button) return false;
    const rect = button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
  });
}

// A live observation can arrive while the player is about to return to the list.
export async function observeEmptyChest() {
  const { poi, origins, replaceLoot } = await import('./src/catalog.js');
  const chest = poi[0]?.find((row) => row[9] === 205877);
  const origin = origins[0];
  if (!chest || !origin) throw Error('Missing tier I chest');
  const x = origin[0] + chest[1];
  const z = origin[1] - chest[2];
  replaceLoot({ id: 1, tier: 1, rev: 1, items: [], containers: [[99, x, chest[3], z, true, []]] }, 2);
  window.dispatchEvent(new Event('atlas-loot'));
}
