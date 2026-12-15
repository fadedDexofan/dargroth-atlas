export const calculatorEdits = async () => {
  const field = document.querySelector('.settings input[type=number]');
  const panel = document.querySelector('#labBody');
  if (!(field instanceof HTMLInputElement) || !(panel instanceof HTMLElement)) throw Error('Calculator unavailable');
  const watch = new MutationObserver(() => {});
  watch.observe(panel, { childList: true, subtree: true });
  const states = [];
  let ms = 0,
    added = 0;
  for (const v of [1, 12, 125, 12, 1, 0, 3, 35, 350, 35, 3, 0]) {
    await new Promise<number>(requestAnimationFrame);
    const t = performance.now();
    field.value = String(v);
    field.dispatchEvent(new Event('input'));
    if (!panel.offsetHeight) throw Error('Calculator layout failed');
    ms += performance.now() - t;
    for (const r of watch.takeRecords()) {
      added += [...r.addedNodes].filter((el) => el.nodeType === 1).length;
    }
    const rows = [...panel.querySelectorAll('.stat')];
    if (rows.length !== 15) throw Error('missing metric');
    states.push(rows.map((row) => row.textContent).sort());
  }
  watch.disconnect();
  return { ms, added, states };
};

export const filterItems = async () => {
  const input = document.querySelector('#labBody input[type=search]');
  const list = document.querySelector('.itemGrid');
  if (!(input instanceof HTMLInputElement) || !(list instanceof HTMLElement)) throw Error('Item search unavailable');
  const original = [...list.children],
    seen = new Set(original),
    samples = [];
  const { equipment } = await import('./src/catalog.js');
  const { normalizeName } = await import('./src/item-search.js');
  for (const query of ['d', 'da', 'das', 'da', 'd', '', 'r', 'ru', 'rus', 'rust', 'rusty', '']) {
    await new Promise<number>(requestAnimationFrame);
    const t = performance.now();
    input.value = query;
    input.dispatchEvent(new Event('input'));
    if (!list.offsetHeight) throw Error('Missing list layout');
    samples.push(performance.now() - t);
    const cards = [...list.children];
    const expected = equipment.armor.filter((item) => {
      if (item.search === undefined) throw Error('Missing item search index');
      return item.search.includes(normalizeName(query));
    });
    if (
      !expected.length ||
      cards.length !== expected.length ||
      cards.some((card, i) => card.getAttribute('data-item') !== expected[i]?.id)
    )
      throw Error('Results changed: ' + query);
    cards.forEach((card) => seen.add(card));
  }
  return [samples, seen.size - original.length];
};

export const reopenRelief = async () => {
  const open = document.getElementById('openRelief'),
    close = document.getElementById('reliefClose');
  const relief = document.getElementById('relief'),
    terrain = document.getElementById('terrain');
  const read = document.getElementById('read3');
  if (
    !open?.onclick ||
    !close ||
    !read ||
    !(relief instanceof HTMLDialogElement) ||
    !(terrain instanceof HTMLCanvasElement)
  )
    throw Error('Relief unavailable');
  const tick = () => new Promise<number>(requestAnimationFrame);
  const samples = [];
  for (let i = 0; i < 9; i++) {
    await tick();
    const t = performance.now();
    await open.onclick(new PointerEvent('click'));
    const ready = performance.now();
    await tick();
    await tick();
    const end = performance.now();
    if (!relief.open || terrain.width < 300 || !read.textContent.includes('×5')) throw Error('Chest selection lost');
    samples.push([ready - t, end - t]);
    const closed = new Promise((resolve) => relief.addEventListener('close', resolve, { once: true }));
    close.click();
    await closed;
  }
  return samples;
};

export const librarySearch = async (queries: string[]) => {
  const term = document.querySelector('#term'),
    list = document.querySelector('#libRows'),
    stats = [];
  if (!(term instanceof HTMLInputElement) || !(list instanceof HTMLElement)) throw Error('Search unavailable');
  for (const q of queries) {
    await new Promise<number>(requestAnimationFrame);
    const t = performance.now();
    term.value = q;
    term.dispatchEvent(new Event('input'));
    if (!list.offsetHeight) throw Error('Missing list layout');
    stats.push([performance.now() - t, list.querySelectorAll('article').length]);
  }
  return stats;
};
