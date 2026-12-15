import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { afterAll, afterEach, beforeEach, test, vi } from 'vitest';
import { Control, control } from '#tests/fixtures/route';
import { entry, required } from '#atlas/entry';

vi.stubGlobal('document', {
  getElementById: control,
  querySelector: () => null,
  createElement: () => new Control(),
  documentElement: { lang: 'en' },
});
vi.stubGlobal('location', new URL('http://127.0.0.1:19747/'));
vi.stubGlobal('innerWidth', 1200);
vi.stubGlobal('HTMLElement', class {});
vi.stubGlobal('Option', class {});
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
  },
);
const root = new URL('../web/data/v0.4/', import.meta.url);
vi.stubGlobal('fetch', async (url: URL) => {
  assert.ok(url.href.startsWith(root.href));
  return new Response(await readFile(url, 'utf8'));
});

const hooks = registerHooks({
  resolve(name, ctx, next) {
    if (
      name === './map.js' ||
      name === './markers.js' ||
      (name === './terms.js' && ctx.parentURL !== import.meta.resolve('#atlas/catalog'))
    )
      return { shortCircuit: true, url: import.meta.resolve('#tests/fixtures/route') };
    return next(name, ctx);
  },
});
const { swapPlan } = await import('#atlas/planner');
const { atlasState, key } = await import('#atlas/ui');
const { routeUI, go } = await import('#atlas/route');
const { startLive } = await import('#atlas/live');
const { storyPage } = await import('#atlas/walkthrough');
hooks.deregister();
afterAll(() => vi.unstubAllGlobals());
afterEach(() => {
  vi.useRealTimers();
});

const hero = { live: true, id: 7, tier: 1, frame: 1, x: 12, y: 2, z: 14, dx: 0, dz: 1, events: [] };
const storage = new Map<string, string>();
const write = vi.fn((key: string, value: string) => {
  storage.set(key, value);
});
beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal('window', new EventTarget());
  control('lab').open = false;
  write.mockReset();
  storage.clear();
  vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null, setItem: write });
  vi.stubGlobal('fetch', async () => Response.json({ live: false }));
  Object.assign(atlasState, {
    profile: 'offline',
    live: null,
    automatic: {},
    done: {},
    plan: null,
    oldTier: -1,
    tier: 0,
    step: 0,
    veil: false,
    storageAvailable: true,
  });
  routeUI();
  startLive();
  await vi.advanceTimersByTimeAsync(0);
});

async function poll(data: unknown) {
  vi.stubGlobal('fetch', async () => Response.json(data));
  await vi.advanceTimersToNextTimerAsync();
  assert.notEqual(control('status').textContent, 'Game disconnected');
}
const story = () => control('story').all();
function walkthrough() {
  const container = document.getElementById('story');
  assert.ok(container);
  container.replaceChildren();
  const refresh = storyPage(container, {
    selected: null,
    openPage: vi.fn(),
    refresh: vi.fn(),
    items: { category: '', query: '', missingOnly: false },
  });
  control('lab').open = true;
  window.addEventListener('live-update', refresh);
}
function check(index: number) {
  const row = entry(control('steps').children, index);
  return required(row.all().find((n) => n.type === 'checkbox'));
}
function stage(id: string) {
  return required(story().find((n) => n.dataset.stage === id));
}
function mark(id: string) {
  return required(
    stage(id)
      .all()
      .find((n) => n.className === 'stageMark'),
  );
}

test('Live route marks require a connected hero, including the first poll and disconnect', async () => {
  assert.equal(control('complete').disabled, true);
  assert.equal(check(0).disabled, true);
  await poll(hero);
  assert.equal(atlasState.profile, '7');
  assert.equal(control('complete').disabled, false);
  assert.equal(check(0).disabled, false);
  walkthrough();
  assert.equal(mark('0_0').textContent, 'Complete step');
  await poll({ live: false });
  assert.equal(control('complete').disabled, true);
  assert.equal(check(0).disabled, true);
  assert.ok(!story().some((n) => n.className === 'stageMark'));
});

test('restoring a save removes automatic progress while preserving this hero’s manual marks', async () => {
  await poll(hero);
  walkthrough();
  mark('0_0').click();
  assert.equal(check(0).checked, true);
  await poll({ ...hero, events: ['Page', 'BellNote'] });
  assert.equal(control('complete').textContent, '✓ Game');
  assert.equal(check(1).disabled, true);
  assert.ok(
    stage('0_1')
      .all()
      .some((n) => n.textContent === '✓ Game'),
  );
  assert.deepEqual(atlasState.done, { '0_0': true });

  await poll(hero);
  assert.equal(control('complete').textContent, '✓ Done');
  assert.equal(check(1).checked, false);
  assert.equal(mark('0_1').textContent, 'Complete step');
  await poll({ ...hero, id: 8 });
  assert.equal(check(0).checked, false);
  await poll(hero);
  assert.equal(check(0).checked, true);
  assert.equal(atlasState.step, 1);
  check(0).click();
  assert.equal(check(0).checked, false);
  assert.deepEqual(atlasState.done, { '0_0': false });
});

test('a reordered locked stage becomes the next objective only while its prerequisite is complete', async () => {
  await poll(hero);
  atlasState.veil = true;
  // Put the dependent stage first, then its prerequisite, ahead of the rest.
  assert.ok(swapPlan(0, 4, -4));
  assert.ok(swapPlan(0, 3, -2));
  walkthrough();
  const visible = () => story().flatMap((n) => n.dataset.stage ?? []);
  assert.deepEqual(visible(), ['0_3']);
  mark('0_3').click();
  assert.deepEqual(visible(), ['0_4', '0_3']);
  assert.equal(check(1).checked, true);
  assert.equal(key(atlasState.step), '0_0');
  required(story().find((n) => n.textContent === 'Next objective')).click();
  assert.equal(key(atlasState.step), '0_4');
  walkthrough();
  mark('0_3').click();
  assert.deepEqual(visible(), ['0_3']);
  assert.equal(check(1).checked, false);
  assert.ok(
    control('detail')
      .all()
      .some((n) => n.textContent === '№2'),
  );
});

test('failed undo keeps the persisted mark, selected step and both displays intact', async () => {
  await poll(hero);
  check(2).click();
  walkthrough();
  write.mockImplementation(() => {
    throw Error('quota');
  });
  assert.equal(check(2).click(), false);
  mark('0_2').click();
  assert.equal(mark('0_2').textContent, 'Mark incomplete');
  assert.match(required(story().find((n) => n.className === 'saveWarning')).textContent, /Could not save/);
  assert.equal(check(2).checked, true);
  assert.equal(atlasState.step, 0);
  assert.deepEqual(atlasState.done, { '0_2': true });
  assert.equal(storage.get('sid-live04.7.done'), '{"0_2":true}');
});

test('Tier IV reward hints refresh on quest changes without a new event or a change of objective', async () => {
  const quest = { returned: 5, active: true, sealed: false, rewardUsed: false };
  atlasState.tier = 3;
  await poll({ ...hero, tier: 4, quest });
  go(14, false);
  walkthrough();
  const hints = () =>
    stage('3_14')
      .all()
      .map((n) => n.textContent)
      .join(' ');
  assert.match(hints(), /Ready to seal/);
  await poll({ ...hero, tier: 4, quest: { ...quest, sealed: true } });
  assert.match(hints(), /Reward available/);
  await poll({ ...hero, tier: 4, quest: { ...quest, sealed: true, rewardUsed: true } });
  assert.match(hints(), /Reward claimed/);
  assert.doesNotMatch(hints(), /Reward available/);
  assert.equal(key(atlasState.step), '3_14');
  assert.equal(check(14).checked, false);
});
