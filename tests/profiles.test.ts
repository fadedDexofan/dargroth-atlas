import ru from '../web/data/v0.4/ru.json' with { type: 'json' };
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { afterAll, beforeEach, test, vi } from 'vitest';
import type { Plan } from '#atlas/profiles';
import { entry } from '#atlas/entry';

// Read the same scene, route, equipment and class data as the standalone map.
// Leave painting and navigation to the browser tests.
class Store {
  private readonly data = new Map<string, string>();
  get length() {
    return this.data.size;
  }
  key(i: number) {
    return Array.from(this.data.keys())[i] ?? null;
  }
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
}

const accept = vi.fn((_message: string) => true);
const notify = vi.fn();
const reload = vi.fn();
const classPick = { value: 'BlackSmith', options: [{ value: 'BlackSmith', textContent: 'Blacksmith' }] };
const controls = new Map<string, unknown>([
  ['classPick', classPick],
  ['map', { getContext: () => ({}) }],
  ['runButton', { querySelector: () => null }],
  ['status', {}],
  ['language', {}],
  ['info', {}],
]);
vi.stubGlobal('document', {
  getElementById: (id: string) => controls.get(id) ?? null,
  querySelector: () => null,
  body: { classList: { add: vi.fn() } },
  documentElement: { lang: 'en' },
});
const page = Object.assign(new URL('https://fadeddexofan.github.io/dargroth-atlas/'), { reload });
vi.stubGlobal('location', page);
vi.stubGlobal('confirm', accept);
vi.stubGlobal('alert', notify);
const root = new URL('../web/data/v0.4/', import.meta.url);
vi.stubGlobal('fetch', async (url: URL) => {
  assert.ok(url.href.startsWith(root.href));
  return new Response(await readFile(url, 'utf8'));
});
const hooks = registerHooks({
  resolve(name, ctx, next) {
    if (name === './map.js' || name === './route.js' || name === './markers.js')
      return {
        shortCircuit: true,
        url: import.meta.resolve('#tests/fixtures/planner'),
      };
    return next(name, ctx);
  },
});
const profiles = await import('#atlas/profiles');
const planner = await import('#atlas/planner');
const storage = await import('#atlas/storage');
const runs = await import('#atlas/runs');
const { initSharing } = await import('#atlas/sharing');
const { saveNamed, backupForDownload } = await import('#atlas/builds');
const { atlasState, defaults, prefix, key } = await import('#atlas/ui');
const catalog = await import('#atlas/catalog');
const { validGear, shoppingList } = await import('#atlas/gear');
const { emptyConfig, validConfig } = await import('#atlas/config');
hooks.deregister();
afterAll(() => vi.unstubAllGlobals());

let store: Store;
const slot = prefix + 'sid-live04.plan-BlackSmith.';
beforeEach(() => {
  store = new Store();
  vi.stubGlobal('localStorage', store);
  vi.stubGlobal('window', new EventTarget());
  page.href = 'https://fadeddexofan.github.io/dargroth-atlas/';
  classPick.value = 'BlackSmith';
  accept.mockClear();
  notify.mockClear();
  reload.mockClear();
  atlasState.storageAvailable = true;
  atlasState.restoring = false;
  atlasState.tier = 0;
  atlasState.step = 0;
  planner.switchHero('plan-BlackSmith');
});

function plan(): Plan {
  return {
    format: 'atlas-04-plan-1',
    class: 'BlackSmith',
    order: defaults.map((steps) => steps.slice().reverse()),
    targets: { WeaponSwords: 5 },
    goals: ['hardy', 'steel_nerves'],
    wishes: ['stone_listener'],
    gear: ['ring_reader_seal'],
    pins: ['c/Will', 't/hardy'],
    config: { ...emptyConfig(), armor: 'armor57822', delta: { Constitution: 1 } },
  };
}

test('a shared build changes class settings but keeps notes, progress, and private counters local', () => {
  storage.save('notes', [[1, 32, 84, 'private']]);
  storage.save('done', { '0_1': true });
  storage.save('count-hardy', 7);
  storage.save('trail', [[1, 45, 87]]);
  const incoming = plan();
  accept.mockReturnValueOnce(false);
  assert.equal(profiles.usePlan(incoming), undefined);
  assert.equal(store.getItem(slot + 'gear'), null);
  assert.equal(profiles.usePlan(incoming), true);
  assert.deepEqual(atlasState.notes, [[1, 32, 84, 'private']]);
  assert.equal(storage.finished('0_1'), true);
  assert.equal(storage.read('count-hardy', null), 7);
  assert.deepEqual(atlasState.track, [[1, 45, 87]]);
  assert.deepEqual(profiles.snapshot(), incoming);
  planner.switchHero('plan-Thief');
  assert.deepEqual(atlasState.notes, []);
  assert.equal(storage.finished('0_1'), false);
  assert.equal(storage.read('count-hardy', null), null);
  planner.switchHero('plan-BlackSmith');
  assert.deepEqual(profiles.snapshot(), incoming);
});

test('invalid imports are rejected before any change to the active run', () => {
  const valid = plan();
  assert.ok(profiles.validPlan(valid));
  const order = structuredClone(valid.order);
  entry(order, 0).fill(0);
  for (const change of [
    { class: 'constructor' },
    { format: 'dargroth-local-1' },
    { order },
    { order: [] },
    { goals: ['hardy', 'hardy'] },
    { goals: ['steel_nerves', 'marked_by_darkness'] },
    { goals: ['stone_listener'] },
    { wishes: ['stone_listener', 'whisper_possessed'] },
    { wishes: ['hardy'] },
    { targets: { WeaponSwords: 0 } },
    { targets: { WeaponSwords: 11 } },
    { targets: { 'x.y': 3 } },
    { pins: ['x/Will'] },
    { pins: Array<string>(513).fill('c/Will') },
    { gear: ['armor57822', 'armor57822'] },
    { gear: ['not-in-catalog'] },
    { config: { ...valid.config, notes: [] } },
  ])
    assert.throws(() => profiles.usePlan({ ...valid, ...change }), /plan/);
  assert.equal(accept.mock.calls.length, 0);
  assert.equal(store.length, 0);
});

test('calculator settings accept both endpoints and reject missing or out-of-range fields', () => {
  const config = emptyConfig();
  assert.ok(validConfig(config));
  assert.ok(
    validConfig({
      ...config,
      base: 800,
      cargo: 999,
      resist: 100,
      reading: 100,
      location: 4,
      floor: 4,
      mode: 2,
      delta: { Constitution: -50, Will: 50 },
    }),
  );
  for (const k of Object.keys(config)) {
    const copy = { ...config };
    Reflect.deleteProperty(copy, k);
    assert.equal(validConfig(copy), false, k);
  }
  for (const change of [
    { armor: 'ring_reader_seal' },
    { delta: { Health: 3 } },
    { delta: { Strength: -51 } },
    { delta: { Will: 51 } },
    { base: 50 },
    { reading: Infinity },
    { resist: NaN },
    { cargo: -0.1 },
    { mode: 3 },
    { location: 0 },
    { floor: 2.5 },
  ])
    assert.equal(validConfig({ ...config, ...change }), false);
});

test('an unavailable or corrupt entry uses the caller default without overwriting the saved value', () => {
  for (const raw of ['{', 'null', '[true]', '[[2,0,0]]']) {
    store.setItem(slot + 'notes', raw);
    assert.deepEqual(storage.read('notes', []), []);
    assert.equal(store.getItem(slot + 'notes'), raw);
  }
  for (const [name, good, bad] of [
    ['count-hardy', 20, 21],
    ['count-steel_nerves', 0, -1],
    ['archive', { n1017: 2 }, { n1017: 3 }],
    ['done', { '1_3': false }, { '1_3': 1 }],
    ['outcomes', { '1_3': 'peace' }, { '1_3': 'invalid' }],
    ['trail', [[1, 30, 40]], [[1, 30, NaN]]],
    ['collected', ['armor57822'], ['nonexistent']],
    ['pins', ['t/hardy'], ['bogus/hardy']],
  ] as const) {
    assert.equal(storage.validProfileValue(name, good), true, name);
    assert.equal(storage.validProfileValue(name, bad), false, name);
  }
});

test('moving a route step preserves the selected objective and refuses invalid or unsaved moves', () => {
  const first = entry(entry(catalog.routes, 0), 0);
  assert.equal(planner.swapPlan(0, 0, -1), false);
  assert.equal(planner.swapPlan(0, 0, 1), true);
  assert.equal(atlasState.step, 1);
  assert.equal(key(atlasState.step), '0_0');
  assert.equal(entry(entry(catalog.routes, 0), 1), first);
  const saved = structuredClone(atlasState.plan);
  vi.spyOn(store, 'setItem').mockImplementationOnce(() => {
    throw Error('quota');
  });
  assert.equal(planner.swapPlan(0, 1, 1), false);
  assert.equal(atlasState.storageAvailable, false);
  assert.deepEqual(atlasState.plan, saved);
  assert.deepEqual(storage.read('order', []), saved);
});

test('named runs are scoped by class and require their own valid label', () => {
  const id = 'plan-Hunter-' + 'a'.repeat(24);
  store.setItem(prefix + 'atlas04class', 'Hunter');
  store.setItem(prefix + 'atlas.active.Hunter', JSON.stringify(id));
  store.setItem(prefix + 'atlas.active.Thief', JSON.stringify(id));
  assert.equal(runs.activeRun('Hunter'), 'plan-Hunter');
  store.setItem(prefix + 'sid-live04.' + id + '.name', JSON.stringify('Rope route'));
  planner.startPlanner();
  assert.equal(atlasState.profile, id);
  assert.equal(runs.activeRun('Thief'), 'plan-Thief');
  assert.equal(runs.validName(' '.repeat(5)), false);
  assert.equal(runs.validName('a'.repeat(43)), false);
  assert.ok(runs.validName('a'.repeat(42)));
  store.setItem(prefix + 'atlas.active.Hunter', '{');
  assert.equal(runs.activeRun('Hunter'), 'plan-Hunter');
});

test('late writes cannot replace an imported trail while waiting for reload', () => {
  const stale: [number, number, number][] = [[1, 304.5, -11.5]];
  const trail = [[1, 230.5, 21.5]];
  assert.ok(storage.save('trail', stale));
  const backup = { format: 'dargroth-local-1', entries: [['sid-live04.plan-BlackSmith.trail', trail]] };
  accept.mockReturnValueOnce(false);
  profiles.restore(backup);
  assert.ok(storage.save('trail', stale));
  accept.mockReturnValueOnce(true);
  profiles.restore(backup);
  assert.ok(atlasState.restoring);
  assert.deepEqual(storage.read('trail', []), trail);
  // A pending Live poll rejects when the old tab unloads. Its disconnect
  // handler still knows only the pre-import coordinates.
  assert.equal(storage.save('trail', stale), false);
  assert.deepEqual(storage.read('trail', []), trail);
  assert.ok(atlasState.storageAvailable);
});

test('a private backup round-trips profile and shelf data, preserving unrelated keys', () => {
  const id = 'plan-BlackSmith-' + '1'.repeat(24);
  const saved = plan();
  const label = ru['Crimson Swords camp'];
  vi.stubGlobal('prompt', () => '  ' + label + '  ');
  const refresh = vi.fn();
  saveNamed(saved, refresh);
  assert.equal(refresh.mock.calls.length, 1);
  store.setItem(prefix + 'atlas.active.BlackSmith', JSON.stringify(id));
  store.setItem(prefix + 'sid-live04.' + id + '.name', JSON.stringify(label));
  store.setItem(prefix + 'atlas04class', 'BlackSmith');
  store.setItem(prefix + 'sid-live04.937.trail', '[[1,2,3]]');
  storage.save('notes', [[3, 55, 71, label]]);
  store.setItem(prefix + 'sid-live04.937.loot', '["private"]');
  store.setItem(prefix + 'atlas.active.Unknown', '"unknown"');
  store.setItem('other-project:sid-live04.123.notes', '[]');
  store.setItem(prefix + 'seenVersion', '0.27.0');
  const backup = profiles.backup();
  assert.deepEqual(
    new Map(backup.entries),
    new Map<string, unknown>([
      ['atlas04class', 'BlackSmith'],
      ['atlas.active.BlackSmith', id],
      ['sid-live04.' + id + '.name', label],
      ['sid-live04.937.trail', [[1, 2, 3]]],
      ['sid-live04.plan-BlackSmith.notes', [[3, 55, 71, label]]],
      ['atlas.shelf', [{ name: label, plan: saved }]],
    ]),
  );
  store = new Store();
  vi.stubGlobal('localStorage', store);
  storage.save('notes', []);
  storage.save('goals', ['bad_blood']);
  accept.mockReturnValueOnce(false);
  profiles.restore(backup);
  assert.deepEqual(storage.read('notes', []), []);
  assert.equal(reload.mock.calls.length, 0);
  assert.match(entry(accept.mock.calls, 0)[0], /Existing entries to replace · 1/);
  profiles.restore(JSON.parse(JSON.stringify(backup)));
  assert.equal(reload.mock.calls.length, 1);
  assert.ok(atlasState.restoring);
  assert.deepEqual(storage.read('notes', []), [[3, 55, 71, label]]);
  assert.deepEqual(storage.read('goals', []), ['bad_blood']);
  assert.equal(runs.activeRun('BlackSmith'), id);
  assert.equal(store.getItem(prefix + 'atlas04class'), 'BlackSmith');
  assert.deepEqual(profiles.shelf(), [{ name: label, plan: saved }]);
});

test('restore checks every row before confirmation and rolls back a partial write', () => {
  const notes = ['sid-live04.plan-BlackSmith.notes', [[0, 5, 8, 'new']]];
  const hero = ['atlas04class', 'Hunter'];
  const backup = { format: 'dargroth-local-1', entries: [notes, hero, ['atlas.shelf', []]] };
  storage.save('notes', [[0, 3, 6, 'original']]);
  store.setItem(profiles.shelfKey, '[null]');
  for (const entries of [
    [],
    [notes, notes],
    [hero, ['forbidden', true]],
    [notes, ['atlas.active.Thief', 'plan-Hunter']],
    [hero, ['atlas.shelf', [{ name: 'incomplete' }]]],
    [notes, ['sid-live04.1.name', 'private']],
    [hero, ['sid-live04.1.notes']],
  ]) {
    assert.throws(() => profiles.restore({ ...backup, entries }), /invalid backup/);
  }
  assert.equal(accept.mock.calls.length, 0);
  const write = store.setItem.bind(store);
  vi.spyOn(store, 'setItem').mockImplementation((key, value) => {
    if (key === profiles.shelfKey) throw Error('quota');
    write(key, value);
  });
  assert.throws(() => profiles.restore(backup), /quota/);
  assert.equal(store.length, 2);
  assert.equal(store.getItem(profiles.shelfKey), '[null]');
  assert.deepEqual(storage.read('notes', []), [[0, 3, 6, 'original']]);
  assert.equal(reload.mock.calls.length, 0);
  assert.equal(atlasState.restoring, false);
});

test('the shelf filters invalid builds and reports failed saves without refreshing', () => {
  const valid = { name: 'A', plan: plan() };
  store.setItem(profiles.shelfKey, JSON.stringify([valid, null, { ...valid, name: 'x'.repeat(65) }]));
  assert.deepEqual(profiles.shelf(), [valid]);
  store.setItem(profiles.shelfKey, '{');
  assert.deepEqual(profiles.shelf(), []);
  const refresh = vi.fn();
  vi.stubGlobal('prompt', () => 'Build');
  vi.spyOn(store, 'setItem').mockImplementationOnce(() => {
    throw Error('quota');
  });
  saveNamed(plan(), refresh);
  assert.equal(refresh.mock.calls.length, 0);
  assert.equal(notify.mock.calls.length, 1);
  assert.equal(store.getItem(profiles.shelfKey), '{');
});

test('a full store leaves the previous build visible without reporting a successful save', () => {
  const keep = [{ name: 'Keep', plan: plan() }];
  assert.ok(profiles.updateShelf(keep));
  const refresh = vi.fn();
  vi.stubGlobal('prompt', () => 'New');
  vi.spyOn(store, 'setItem').mockImplementationOnce(() => {
    throw Error('quota');
  });
  saveNamed(plan(), refresh);
  assert.deepEqual(profiles.shelf(), keep);
  assert.equal(refresh.mock.calls.length, 0);
  assert.deepEqual(notify.mock.calls, [['Browser storage full.']]);
});

test('save reads the shelf again after the naming dialog and preserves changes in a second tab', () => {
  const previous = { name: 'A', plan: plan() };
  const added = { name: 'B', plan: { ...plan(), class: 'Hunter' } };
  const refresh = vi.fn();
  assert.ok(profiles.updateShelf([previous]));
  const prompt = vi.fn(() => {
    assert.ok(profiles.updateShelf([previous, added]));
    return ' C ';
  });
  vi.stubGlobal('prompt', prompt);
  saveNamed(null, refresh);
  assert.equal(prompt.mock.calls.length, 0);
  saveNamed(plan(), refresh);
  assert.equal(refresh.mock.calls.length, 1);
  const expected = [previous, added, { name: 'C', plan: plan() }];
  assert.deepEqual(profiles.shelf(), expected);
  for (const reply of [null, '   ']) {
    vi.stubGlobal('prompt', () => reply);
    saveNamed(plan(), refresh);
    assert.equal(refresh.mock.calls.length, 1);
    assert.deepEqual(profiles.shelf(), expected);
  }
  assert.equal(notify.mock.calls.length, 0);
});

test('a failed read after naming a build cannot replace the shelf with a single row', () => {
  const existing = [{ name: 'Keep', plan: plan() }];
  assert.ok(profiles.updateShelf(existing));
  const refresh = vi.fn();
  vi.stubGlobal('prompt', () => {
    vi.spyOn(store, 'getItem').mockImplementationOnce(() => {
      throw Error('unavailable');
    });
    return 'Other';
  });
  saveNamed(plan(), refresh);
  assert.deepEqual(profiles.shelf(), existing);
  assert.equal(refresh.mock.calls.length, 0);
  assert.equal(notify.mock.calls.length, 1);
});

test('unreadable builds must not be overwritten, even when the storage still accepts writes', () => {
  const keep = { name: 'Keep', plan: plan() };
  const refresh = vi.fn();
  const prompt = vi.fn(() => 'New');
  vi.stubGlobal('prompt', prompt);
  for (const value of ['{', 'null', '{}', JSON.stringify([keep, null])]) {
    store.setItem(profiles.shelfKey, value);
    saveNamed(plan(), refresh);
    assert.equal(store.getItem(profiles.shelfKey), value);
    assert.equal(refresh.mock.calls.length, 0);
  }
  assert.equal(notify.mock.calls.length, 4);
  assert.equal(prompt.mock.calls.length, 0);
});

test('a damaged row cannot hide healthy builds from a private backup', () => {
  const keep = { name: 'Keep', plan: plan() };
  const broken = JSON.stringify([null, keep, { name: ' ', plan: plan() }]);
  store.setItem(profiles.shelfKey, broken);
  assert.deepEqual(profiles.backup().entries, [['atlas.shelf', [keep]]]);
  store.setItem(slot + 'notes', '{');
  assert.ok(storage.save('trail', [[1, 2, 3]]));
  accept.mockReturnValueOnce(false);
  assert.equal(backupForDownload(), undefined);
  assert.match(entry(accept.mock.calls, 0)[0], /Download a backup of the rest/);
  const data = backupForDownload();
  assert.ok(data);
  assert.equal(accept.mock.calls.length, 2);
  assert.deepEqual(new Map(data.entries).get('atlas.shelf'), [keep]);
  assert.deepEqual(profiles.shelf(), [keep]);
  assert.deepEqual(new Map(data.entries).get('sid-live04.plan-BlackSmith.trail'), [[1, 2, 3]]);
  assert.equal(store.getItem(profiles.shelfKey), broken);
  assert.equal(store.getItem(slot + 'notes'), '{');
  accept.mockReturnValueOnce(false);
  profiles.restore(data);
  assert.match(entry(accept.mock.calls, 2)[0], /Saved builds · 1/);
  assert.match(entry(accept.mock.calls, 2)[0], /replace your entire list of saved builds/);
  assert.equal(store.getItem(profiles.shelfKey), broken);
  assert.equal(reload.mock.calls.length, 0);
  profiles.restore(data);
  assert.equal(reload.mock.calls.length, 1);
  assert.equal(store.getItem(profiles.shelfKey), JSON.stringify([keep]));
  assert.equal(store.getItem(slot + 'notes'), '{');
});

test.each([
  ['targets', { WeaponSwords: 0 }],
  ['pins', Array<string>(513).fill('c/Will')],
] as const)('reject backup values for %s that cannot be saved as a build', (field, value) => {
  const data = { format: 'dargroth-local-1', entries: [['sid-live04.plan-BlackSmith.' + field, value]] };
  assert.throws(() => profiles.restore(data), /invalid backup/);
  assert.equal(store.length, 0);
  assert.equal(accept.mock.calls.length, 0);
  assert.equal(reload.mock.calls.length, 0);
});

test('a damaged shelf cannot erase healthy builds on another device', () => {
  store.setItem(profiles.shelfKey, '[null]');
  assert.equal(backupForDownload(), undefined);
  assert.equal(accept.mock.calls.length, 0);
  assert.equal(notify.mock.calls.length, 1);
  assert.ok(storage.save('notes', [[1, 2, 3, 'Private']]));
  const data = backupForDownload();
  assert.ok(data);
  assert.deepEqual(data.entries, [['sid-live04.plan-BlackSmith.notes', [[1, 2, 3, 'Private']]]]);
  const keep = [{ name: 'Keep', plan: plan() }];
  assert.ok(profiles.updateShelf(keep));
  profiles.restore(data);
  assert.deepEqual(profiles.shelf(), keep);
});

test('a complete backup downloads without confirmation, including a deliberately empty shelf', () => {
  assert.ok(profiles.updateShelf([]));
  assert.deepEqual(backupForDownload(), { format: 'dargroth-local-1', entries: [['atlas.shelf', []]] });
  assert.equal(accept.mock.calls.length, 0);
  assert.equal(notify.mock.calls.length, 0);
});

test('a failed storage read stops the download without replacing the saved build', () => {
  const existing = [{ name: 'Keep', plan: plan() }];
  assert.ok(profiles.updateShelf(existing));
  vi.spyOn(store, 'getItem').mockImplementationOnce(() => {
    throw Error('denied');
  });
  assert.equal(backupForDownload(), undefined);
  assert.equal(accept.mock.calls.length, 0);
  assert.deepEqual(notify.mock.calls, [['Could not create a backup. Check browser storage.']]);
  assert.deepEqual(profiles.shelf(), existing);
});

test('the shopping list deduplicates planned armor and grimoires, retaining each source of progress', () => {
  const book = 'artifact_grimoire_voices';
  const gear = ['armor57822', book, 'ring_reader_seal', 'ring_sedrick'];
  assert.ok(validGear(gear));
  const list = shoppingList(gear, 'armor57822', ['stone_listener'], ['ring_sedrick'], {
    progress: { books: [{ id: book, held: false, read: true }] },
    quest: { items: ['ring_reader_seal'] },
  });
  assert.deepEqual(
    list.map(({ item, source, found, read, manual, held }) => [item.id, source, found, read, manual, held]),
    [
      ['armor57822', 'armor', false, false, false, false],
      [book, 'book', true, true, false, false],
      ['ring_reader_seal', 'list', true, false, false, true],
      ['ring_sedrick', 'list', true, false, true, false],
    ],
  );
  const standalone = shoppingList([book, 'unknown'], undefined, [], [], null);
  assert.equal(standalone.length, 1);
  assert.equal(entry(standalone, 0).found, false);
});

function sharing() {
  const send = { onclick: () => {} };
  const copy = { onclick: async () => {}, classList: { toggle: vi.fn() } };
  const download = { classList: { toggle: vi.fn() }, focus: vi.fn() };
  const actions = { hidden: false };
  const url = { value: '', select: vi.fn() };
  const info = { textContent: '' };
  const live = { href: '', hidden: true };
  const dialog = { showModal: vi.fn(), querySelector: () => null, close: vi.fn() };
  const picker = { value: '', files: [] as File[], onchange: async () => {} };
  const history = vi.fn((_state: unknown, _title: string, relative: string) => {
    page.href = new URL(relative, page).href;
  });
  vi.stubGlobal('history', { replaceState: history });
  for (const [id, control] of Object.entries({
    sendPlan: send,
    copyLink: copy,
    shareUrl: url,
    shareInfo: info,
    shareActions: actions,
    toLive: live,
    share: dialog,
    planFile: picker,
    importPlan: {},
    closeShare: {},
    exportPlan: download,
  }))
    controls.set(id, control);
  initSharing();
  return { send, copy, url, info, live, dialog, picker, history, actions, download };
}

test('a local copy prioritizes the portable file but retains a same-origin plan link', () => {
  page.href = 'http://localhost:8080/atlas/';
  const ui = sharing();
  ui.send.onclick();
  assert.match(ui.info.textContent, /only on this computer/);
  assert.deepEqual(ui.download.classList.toggle.mock.calls, [['primary', true]]);
  assert.deepEqual(ui.copy.classList.toggle.mock.calls, [['primary', false]]);
  assert.equal(new URL(ui.url.value).origin, page.origin);
});
test('an unavailable plan never leaves a previous link in the share dialog', () => {
  const ui = sharing();
  ui.send.onclick();
  assert.ok(ui.url.value);
  atlasState.plan = null;
  ui.send.onclick();
  assert.equal(ui.url.value, '');
  assert.equal(ui.actions.hidden, true);
  assert.equal(ui.dialog.showModal.mock.calls.length, 2);
});

test('a shared URL contains only the plan, strips private query parameters and can be reopened', async () => {
  const data = plan();
  profiles.usePlan(data);
  storage.save('notes', [[2, 3, 4, 'secret']]);
  storage.save('collected', ['ring_reader_seal']);
  atlasState.track = [[0, 1, 2]];
  page.search = '?live=1&hero=937&lang=en';
  const ui = sharing();
  ui.send.onclick();
  assert.equal(ui.dialog.showModal.mock.calls.length, 1);
  const url = new URL(ui.url.value);
  assert.equal(url.search, '');
  assert.equal(url.origin + url.pathname, 'https://fadeddexofan.github.io/dargroth-atlas/');
  assert.match(url.hash, /^#plan=[A-Za-z0-9_-]+$/);
  assert.deepEqual(JSON.parse(Buffer.from(url.hash.slice(6), 'base64url').toString()), data);
  assert.equal(new URL(ui.live.href).hash, url.hash);
  const writeText = vi.fn(async (_value: string) => {});
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  await ui.copy.onclick();
  assert.deepEqual(writeText.mock.calls, [[url.href]]);
  assert.match(ui.info.textContent, /Link copied/);
  writeText.mockRejectedValueOnce(Error('permission denied'));
  await ui.copy.onclick();
  assert.equal(ui.url.select.mock.calls.length, 2);
  assert.match(ui.info.textContent, /manually/);
  profiles.usePlan({ ...data, goals: [] });
  page.href = url.href;
  window.dispatchEvent(new Event('hashchange'));
  assert.equal(page.hash, '');
  assert.deepEqual(profiles.snapshot(), data);
  assert.deepEqual(storage.read('notes', []), [[2, 3, 4, 'secret']]);
});

test('invalid links and oversized files are rejected before applying a plan', async () => {
  page.hash = '#plan=invalid-json';
  const ui = sharing();
  assert.equal(page.hash, '');
  page.hash = '#plan=' + 'a'.repeat(90001);
  window.dispatchEvent(new Event('hashchange'));
  for (const body of ['{', ' '.repeat(65537), JSON.stringify(profiles.backup())]) {
    ui.picker.files = [new File([body], 'invalid.json')];
    await ui.picker.onchange();
  }
  assert.equal(notify.mock.calls.length, 5);
  assert.equal(accept.mock.calls.length, 0);
  assert.equal(ui.dialog.close.mock.calls.length, 0);
  const data = plan();
  ui.picker.files = [new File([JSON.stringify(data)], 'plan.json')];
  await ui.picker.onchange();
  assert.equal(ui.dialog.close.mock.calls.length, 1);
  assert.deepEqual(profiles.snapshot(), data);
});

test.each(['gear', 'order', 'targets', 'goals', 'wishes', 'pins', 'config'])(
  'a failed update to %s preserves the entire plan and keeps the import dialog open',
  async (field) => {
    storage.save('gear', ['ring_sedrick']);
    storage.save('targets', { WeaponSwords: 2 });
    storage.save('notes', [[1, 3, 4, 'keep']]);
    planner.applyPlan();
    const before = profiles.snapshot();
    const backup = new Map(profiles.backup().entries);
    const write = store.setItem.bind(store);
    vi.spyOn(store, 'setItem').mockImplementation((k, v) => {
      if (k === slot + field) throw Error('quota');
      write(k, v);
    });
    const ui = sharing();
    ui.picker.files = [new File([JSON.stringify(plan())], 'plan.json')];
    await ui.picker.onchange();
    assert.deepEqual(profiles.snapshot(), before);
    assert.deepEqual(new Map(profiles.backup().entries), backup);
    assert.equal(ui.dialog.close.mock.calls.length, 0);
    assert.equal(notify.mock.calls.length, 1);
  },
);

test('a failed class switch during import leaves the active profile and destination intact', () => {
  store.setItem(prefix + 'atlas04class', 'BlackSmith');
  const before = new Map(profiles.backup().entries);
  const write = store.setItem.bind(store);
  vi.spyOn(store, 'setItem').mockImplementation((k, v) => {
    if (k === prefix + 'atlas04class') throw Error('quota');
    write(k, v);
  });
  assert.equal(profiles.usePlan({ ...plan(), class: 'Hunter' }), false);
  assert.equal(classPick.value, 'BlackSmith');
  assert.equal(atlasState.profile, 'plan-BlackSmith');
  assert.deepEqual(new Map(profiles.backup().entries), before);
});

test('scene inventory is grouped by item key, with separate visibility and availability rules', () => {
  const chest = entry(catalog.poi, 0).find((row) => row[9] === 205877);
  const random = entry(catalog.poi, 1).find((row) => row[9] === 324474);
  assert.ok(chest && random);
  const contents = catalog.pointInfo(0, chest, false).stock;
  assert.ok(contents);
  assert.equal(contents.source, 'Scene items');
  assert.deepEqual(
    contents.rows.map(({ key, count }) => [key, count]),
    [
      ['grindstone_usual', 1],
      ['bolt_usual', 5],
    ],
  );
  assert.equal(catalog.itemLocations.get('bolt_usual')?.filter(([, , , , id]) => id === 205877).length, 1);
  assert.equal(catalog.pointInfo(0, chest, true).stock, undefined);
  assert.equal(catalog.pointInfo(1, random, false).stock?.source, 'Possible loot (9)');
  const door = entry(catalog.poi, 0).find((row) => row[9] === 194176);
  assert.ok(door);
  assert.ok(catalog.linkedPoints(0, door, false).some(({ row }) => row[9] === 198278));
  assert.deepEqual(catalog.linkedPoints(0, door, true), []);
  assert.equal(catalog.groupAvailable(22, true), false);
  assert.equal(catalog.groupAvailable(22, false), true);
  assert.equal(catalog.groupAvailable(24, false), false);
});

test('a live match replaces the scene list only while the observation is unambiguous', (t) => {
  const first = entry(catalog.poi, 0);
  const chest = first.find((row) => row[9] === 205877);
  assert.ok(chest);
  const [ox, oz] = entry(catalog.origins, 0);
  const x = ox + chest[1],
    z = oz - chest[2],
    y = chest[3];
  const info = () => catalog.pointInfo(0, chest, false).stock;
  const original = info();
  const before = catalog.poiRevision;
  t.onTestFinished(() => catalog.replaceLoot(null, 0));
  const frame = { id: 1, tier: 1, rev: 1, items: [] };
  catalog.replaceLoot({ ...frame, containers: [[99, x, y, z, true, []]] }, 2);
  assert.equal(catalog.poiRevision, before + 1);
  assert.equal(info()?.source, 'Live · Contents');
  assert.equal(info()?.state, 'Empty');
  assert.equal(entry(catalog.poi, 0).length, first.length + 1);
  catalog.replaceLoot({ ...frame, containers: [[99, x, y, z, false, null]] }, 2);
  assert.equal(info()?.state, 'Contents unknown');
  catalog.replaceLoot(
    {
      ...frame,
      containers: [
        [99, x, y, z, true, []],
        [100, x, y, z, false, null],
      ],
    },
    2,
  );
  assert.deepEqual(info(), original);
  catalog.replaceLoot({ ...frame, tier: 2, containers: [] }, 2);
  assert.equal(entry(catalog.poi, 0), first);
  assert.deepEqual(info(), original);
});

test('a failed backing request is retried while concurrent and successful reads are shared', async () => {
  const fetcher = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(null, { status: 503 }));
  const failed = catalog.loadBacking(0);
  assert.equal(catalog.loadBacking(0), failed);
  assert.deepEqual(await failed, []);
  const retry = catalog.loadBacking(0);
  assert.notEqual(retry, failed);
  assert.ok((await retry).length);
  assert.equal(catalog.loadBacking(0), retry);
  assert.equal(fetcher.mock.calls.length, 2);
});

test('copying a plan into a new run only switches the active run after all fields are saved', () => {
  storage.save('gear', ['ring_reader_seal']);
  storage.save('notes', [[1, 3, 4, 'private']]);
  const dialog = { close: vi.fn() };
  const form = { onsubmit: (_event: Event) => {} };
  controls.set('createRun', form);
  controls.set('runName', { value: 'Library' });
  controls.set('copyBuild', { checked: true });
  controls.set('runs', dialog);
  controls.set('closeRuns', {});
  runs.initRuns(planner.selectClass, profiles.createRun);
  const before = new Map(profiles.backup().entries);
  const write = store.setItem.bind(store);
  const fail = vi.spyOn(store, 'setItem').mockImplementation((k, v) => {
    if (k.endsWith('.config')) throw Error('quota');
    write(k, v);
  });
  form.onsubmit(new Event('submit'));
  assert.equal(atlasState.profile, 'plan-BlackSmith');
  assert.equal(dialog.close.mock.calls.length, 0);
  assert.equal(notify.mock.calls.length, 1);
  assert.deepEqual(new Map(profiles.backup().entries), before);
  fail.mockRestore();
  form.onsubmit(new Event('submit'));
  assert.equal(dialog.close.mock.calls.length, 1);
  assert.ok(runs.namedRun.test(atlasState.profile));
  assert.equal(runs.runName(atlasState.profile), 'Library');
  assert.deepEqual(storage.read('gear', []), ['ring_reader_seal']);
  assert.deepEqual(atlasState.notes, []);
});

test('a Live backup captures unsaved movement even when browser storage is full', () => {
  planner.switchHero('73');
  storage.save('trail', [[1, 2, 3]]);
  atlasState.track = [
    [1, 2, 3],
    [2, 5, 7],
  ];
  atlasState.live = {
    live: true,
    id: 73,
    tier: 2,
    frame: 2,
    x: -5,
    y: 0,
    z: 7,
    dx: 1,
    dz: 0,
    point: [5, 7],
    hp: 10,
    maxHp: 12,
    sp: 1,
    maxSp: 1,
    kills: 0,
    secrets: 0,
    total: 0,
    locks: 0,
    artifacts: 0,
    events: null,
  };
  vi.spyOn(store, 'setItem').mockImplementation(() => {
    throw Error('quota');
  });
  try {
    const backup = profiles.backup();
    store.removeItem(prefix + 'sid-live04.73.trail');
    const firstBackup = profiles.backup();
    assert.equal(store.length, 0);
    atlasState.track.push([2, 6, 7]);
    assert.deepEqual(firstBackup.entries, backup.entries);
    assert.deepEqual(backup.entries, [
      [
        'sid-live04.73.trail',
        [
          [1, 2, 3],
          [2, 5, 7],
        ],
      ],
    ]);
  } finally {
    atlasState.live = null;
  }
});

test('a failed final trail write survives disconnect and switching heroes, including a cleared trail', () => {
  const first = 'sid-live04.706.trail';
  const second = 'sid-live04.707.trail';
  planner.switchHero('706');
  assert.ok(storage.save('trail', [[1, 2, 3]]));
  planner.switchHero('707');
  assert.ok(storage.save('trail', [[3, 9, 8]]));
  const quota = vi.spyOn(store, 'setItem').mockImplementation(() => {
    throw Error('quota');
  });
  planner.switchHero('706');
  atlasState.track.push([2, 4, 5]);
  assert.equal(storage.save('trail', atlasState.track), false);
  assert.equal(atlasState.live, null);
  const disconnected = profiles.backup();
  assert.deepEqual(disconnected.entries.find(([key]) => key === first)?.[1], [
    [1, 2, 3],
    [2, 4, 5],
  ]);
  planner.switchHero('707');
  assert.deepEqual(atlasState.track, [[3, 9, 8]]);
  atlasState.track = [];
  assert.equal(storage.save('trail', atlasState.track), false);
  planner.switchHero('706');
  assert.deepEqual(atlasState.track, [
    [1, 2, 3],
    [2, 4, 5],
  ]);
  atlasState.track.push([2, 7, 8]);
  const data = backupForDownload();
  assert.ok(data);
  assert.deepEqual(data.entries, [
    [
      first,
      [
        [1, 2, 3],
        [2, 4, 5],
        [2, 7, 8],
      ],
    ],
    [second, []],
  ]);
  assert.deepEqual(disconnected.entries, [
    [
      first,
      [
        [1, 2, 3],
        [2, 4, 5],
      ],
    ],
    [second, [[3, 9, 8]]],
  ]);
  assert.equal(store.getItem(prefix + first), '[[1,2,3]]');
  assert.equal(store.getItem(prefix + second), '[[3,9,8]]');
  quota.mockRestore();
  assert.ok(storage.save('trail', atlasState.track));
  planner.switchHero('707');
  assert.deepEqual(atlasState.track, []);
  assert.ok(storage.save('trail', atlasState.track));
  store.removeItem(prefix + first);
  store.removeItem(prefix + second);
  assert.deepEqual(profiles.backup().entries, []);
});

test('blocked storage offers an optional trail-only export, without creating a phantom hero', () => {
  planner.switchHero('offline');
  const denied = () => {
    throw Error('denied');
  };
  const write = vi.spyOn(store, 'setItem').mockImplementation(denied);
  const read = vi.spyOn(store, 'length', 'get').mockImplementation(denied);
  assert.equal(backupForDownload(), undefined);
  assert.equal(accept.mock.calls.length, 0);
  assert.equal(notify.mock.calls.length, 1);
  planner.switchHero('-14');
  atlasState.track.push([2, 3, 4]);
  assert.equal(storage.save('trail', atlasState.track), false);
  accept.mockReturnValueOnce(false);
  assert.equal(backupForDownload(), undefined);
  const data = backupForDownload();
  assert.deepEqual(data, { format: 'dargroth-local-1', entries: [['sid-live04.-14.trail', [[2, 3, 4]]]] });
  assert.equal(accept.mock.calls.length, 2);
  assert.equal(notify.mock.calls.length, 1);
  read.mockRestore();
  write.mockRestore();
  assert.equal(store.length, 0);
  assert.ok(storage.save('trail', atlasState.track));
});

test('run picker isolates classes, distinguishes imported names and protects the active run', (t) => {
  class Node {
    children: Node[] = [];
    dataset: Record<string, string> = {};
    textContent = '';
    ariaLabel = '';
    onclick = () => {};
    prepend(child: Node) {
      this.children.unshift(child);
    }
    append(child: Node) {
      this.children.push(child);
    }
    replaceChildren() {
      this.children = [];
    }
    querySelector() {
      return null;
    }
  }
  const picker = new Node();
  const rows = new Node();
  const dialog = { showModal: vi.fn(), querySelector: () => null, close: vi.fn() };
  const name = { value: '', setCustomValidity: vi.fn(), reportValidity: vi.fn(), oninput: () => {} };
  const form = { onsubmit: (_event: Event) => {}, reset: vi.fn() };
  const original = controls.get('runButton');
  controls.set('runButton', picker);
  controls.set('runList', rows);
  controls.set('runs', dialog);
  controls.set('createRun', form);
  controls.set('closeRuns', {});
  controls.set('copyBuild', { checked: false });
  controls.set('runName', name);
  const doc = globalThis.document;
  vi.stubGlobal('document', {
    getElementById: (id: string) => controls.get(id) ?? null,
    createElement: () => new Node(),
  });
  t.onTestFinished(() => {
    vi.stubGlobal('document', doc);
    controls.set('runButton', original);
  });
  // Web Storage exposes its stored names as enumerable own properties.
  const add = (id: string, value: string) => {
    const key = prefix + 'sid-live04.' + id + '.name';
    Object.defineProperty(store, key, { enumerable: true, configurable: true, value: true });
    store.setItem(key, JSON.stringify(value));
  };
  const first = 'plan-BlackSmith-' + '1'.repeat(24);
  const second = 'plan-BlackSmith-' + '2'.repeat(24);
  add(first, 'Deep Hall');
  add(second, 'Deep Hall');
  add('plan-Hunter-' + '1'.repeat(24), 'Library');
  const changeClass = vi.fn();
  const create = vi.fn(() => true);
  runs.initRuns(changeClass, create);
  picker.onclick();
  assert.equal(dialog.showModal.mock.calls.length, 1);
  const action = (i: number, j: number) => entry(entry(rows.children, i).children, j);
  assert.equal(rows.children.length, 3);
  assert.equal(action(1, 0).textContent, 'Deep Hall · 1');
  assert.equal(action(2, 2).ariaLabel, 'Delete · Deep Hall · 2');
  for (const text of ['  ', 'DEFAULT', ' deep  HALL ', 'x'.repeat(43)]) {
    name.value = text;
    name.oninput();
    form.onsubmit(new Event('submit'));
  }
  assert.equal(name.reportValidity.mock.calls.length, 4);
  assert.equal(create.mock.calls.length, 0);
  assert.equal(dialog.close.mock.calls.length, 0);
  vi.stubGlobal('prompt', () => 'Default');
  action(1, 1).onclick();
  assert.equal(runs.runName(first), 'Deep Hall');
  vi.stubGlobal('prompt', () => 'Tower');
  action(1, 1).onclick();
  assert.equal(runs.runName(first), 'Tower');
  assert.equal(action(1, 0).textContent, 'Deep Hall');
  action(1, 0).onclick();
  assert.equal(runs.activeRun('BlackSmith'), second);
  assert.equal(changeClass.mock.calls.length, 1);
  atlasState.profile = second;
  picker.onclick();
  accept.mockReturnValueOnce(false);
  action(1, 2).onclick();
  assert.equal(runs.runName(second), 'Deep Hall');
  const fail = vi.spyOn(store, 'setItem').mockImplementationOnce(() => {
    throw Error('quota');
  });
  action(1, 2).onclick();
  assert.equal(runs.runName(second), 'Deep Hall');
  assert.equal(runs.activeRun('BlackSmith'), second);
  fail.mockRestore();
  action(1, 2).onclick();
  assert.equal(runs.activeRun('BlackSmith'), 'plan-BlackSmith');
  assert.equal(runs.runName(second), '');
  assert.equal(runs.runName(first), 'Tower');
  name.value = 'Library';
  form.onsubmit(new Event('submit'));
  assert.equal(create.mock.calls.length, 1);
});
