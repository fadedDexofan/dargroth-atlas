import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { afterEach, test, vi } from 'vitest';
import {
  $,
  atlasState,
  backup,
  draw,
  hint,
  hostedTab,
  enabled,
  focus,
  g,
  pendingTrails,
  replaceLoot,
  resize,
  resetLiveDialogs,
  save,
} from '#tests/fixtures/live';

const current = {
  live: true,
  id: 7,
  tier: 1,
  frame: 1,
  x: 12,
  y: 2,
  z: 14,
  dx: 0,
  dz: 1,
  events: ['BellNote'],
  links: [[0, 1, 2, 3, 'rope']],
  hp: 2,
  maxHp: 3,
  sp: 5,
  maxSp: 6,
  kills: 4,
  secrets: 7,
  total: 9,
  locks: 1,
  artifacts: 2,
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  enabled.clear();
  pendingTrails.clear();
  hostedTab(false);
  hint.textContent = '';
});

async function start(state: unknown) {
  resetLiveDialogs();
  vi.useFakeTimers();
  Object.assign(atlasState, {
    live: null,
    profile: 'offline',
    lastFrame: -1,
    lastEvent: '',
    tier: 0,
    track: [],
    zoom: 1,
  });
  const browser = new EventTarget();
  vi.stubGlobal('window', browser);
  vi.stubGlobal('document', { documentElement: { lang: 'en' } });
  vi.stubGlobal('location', new URL('http://127.0.0.1:19747/'));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private readonly notify: () => void;
      constructor(notify: () => void) {
        this.notify = notify;
      }
      observe() {
        this.notify();
      }
    },
  );
  $('links').checked = $('autoTier').checked = true;
  $('trail').value = 'recent';
  $('follow').checked = false;
  const http = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(state));
  const live = import.meta.resolve('#atlas/live');
  const hud = import.meta.resolve('#atlas/live-hud');
  const mock = import.meta.resolve('#tests/fixtures/live');
  const language = import.meta.resolve('#tests/fixtures/language');
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (context.parentURL === hud) {
        if (name === './ui.js') return { shortCircuit: true, url: mock };
        if (name === './language.js') return { shortCircuit: true, url: language };
      }
      if (context.parentURL === live) {
        if (name === './language.js') return { shortCircuit: true, url: language };
        if (
          [
            './bridge.js',
            './profiles.js',
            './builds.js',
            './map.js',
            './ui.js',
            './storage.js',
            './planner.js',
            './catalog.js',
            './route.js',
          ].includes(name)
        )
          return { shortCircuit: true, url: mock };
      }
      return next(name, context);
    },
  });
  try {
    const module = await import('#atlas/live');
    module.startLive();
    await vi.advanceTimersByTimeAsync(0);
    return { browser, http, ...module };
  } finally {
    hooks.deregister();
  }
}

test('polling follows the hero, draws separated trail segments and only clears a trail on confirmation', async () => {
  const { browser, http, avatar, behind } = await start(current);
  assert.equal(resize.mock.calls.length, 1);
  assert.deepEqual(atlasState.live?.point, [2, 6]);
  assert.deepEqual(atlasState.automatic, { '0_1': true });
  assert.equal($('liveHp').textContent, '2 / 3');
  assert.equal($('liveSp').textContent, '5 / 6');
  assert.equal($('liveArtifacts').textContent, '2');
  assert.equal($('liveDetails').disabled, false);
  assert.equal($('status').title, 'X 12   Y 2   Z 14');
  assert.equal($('linkCount').textContent, '1');
  $('follow').checked = true;
  $('follow').onchange?.();
  assert.deepEqual(focus.mock.calls.at(-1), [2, 6]);
  http.mockResolvedValueOnce(Response.json({ ...current, tier: 2, frame: 2, x: 34, z: 39 }));
  await vi.advanceTimersByTimeAsync(110);
  assert.deepEqual(atlasState.track, [
    [1, 2, 6],
    [2, 4, 1],
  ]);
  assert.equal($('tier').selectedIndex, 1);
  assert.deepEqual(focus.mock.calls.at(-1), [4, 1]);
  $('loc').onclick?.();
  atlasState.track.push([2, 5, 1], [2, 12, 1]);
  $('trail').value = 'whole';
  behind();
  avatar();
  assert.deepEqual(g.moveTo.mock.calls.slice(0, 2), [
    [4, 1],
    [12, 1],
  ]);
  assert.deepEqual(g.lineTo.mock.calls[0], [5, 1]);
  assert.deepEqual(g.translate.mock.calls[0], [4, 1]);
  browser.dispatchEvent(new Event('pagehide'));
  assert.deepEqual(save.mock.calls.at(-1), ['trail', atlasState.track]);
  vi.stubGlobal('confirm', () => false);
  $('resetTrack').onclick?.();
  assert.equal(atlasState.track.length, 4);
  vi.stubGlobal('confirm', () => true);
  $('resetTrack').onclick?.();
  assert.deepEqual(save.mock.calls.at(-1), ['trail', []]);
});

test('recent trail fades and expires while whole trail and backups keep the untimed points', async () => {
  const { behind, http } = await start({ ...current, links: [] });
  const clock = vi.spyOn(performance, 'now');
  try {
    const first = performance.now();
    clock.mockReturnValue(first + 100);
    http.mockResolvedValueOnce(Response.json({ ...current, x: 13, frame: 2, links: [] }));
    await vi.advanceTimersByTimeAsync(110);

    const alpha: number[] = [];
    g.stroke.mockImplementation(() => alpha.push(g.globalAlpha));
    try {
      clock.mockReturnValue(first + 60_100);
      behind();
      assert.deepEqual(alpha, [0.5, 0.5]);
      assert.equal(g.globalAlpha, 1);

      alpha.length = 0;
      clock.mockReturnValue(first + 120_100);
      behind();
      assert.deepEqual(alpha, []);
      assert.deepEqual(atlasState.track, [
        [1, 2, 6],
        [1, 3, 6],
      ]);

      const onchange = $('trail').onchange;
      assert.ok(onchange, 'changing the trail display must request a redraw');
      $('trail').value = 'whole';
      const drawCount = draw.mock.calls.length;
      onchange();
      assert.equal(draw.mock.calls.length, drawCount + 1);
      behind();
      assert.deepEqual(alpha, [1, 1]);
      $('trail').value = 'off';
      alpha.length = 0;
      behind();
      assert.deepEqual(alpha, []);
    } finally {
      g.stroke.mockImplementation(() => undefined);
    }
  } finally {
    clock.mockRestore();
  }
});

test('recent trail uses different opacity bands without joining a jump', async () => {
  const { behind, http } = await start({ ...current, links: [] });
  const clock = vi.spyOn(performance, 'now');
  const first = performance.now();
  try {
    for (const [time, x, frame] of [
      [30_000, 13, 2],
      [90_000, 14, 3],
      [100_000, 20, 4],
    ] as const) {
      clock.mockReturnValue(first + time);
      http.mockResolvedValueOnce(Response.json({ ...current, x, frame, links: [] }));
      await vi.advanceTimersByTimeAsync(110);
    }
    const alpha: number[] = [];
    g.stroke.mockImplementation(() => alpha.push(g.globalAlpha));
    try {
      behind();
      assert.deepEqual(g.lineTo.mock.calls, [
        [3, 6],
        [4, 6],
      ]);
      assert.deepEqual(alpha, [0.4375, 0.4375, 0.9375, 0.9375]);
    } finally {
      g.stroke.mockImplementation(() => undefined);
    }
  } finally {
    clock.mockRestore();
  }
});

test('switching heroes resets recent display even when pending storage reuses the same trail objects', async () => {
  const { behind, http } = await start({ ...current, links: [] });
  const next = { ...current, x: 13, frame: 2, links: [] };
  http.mockResolvedValueOnce(Response.json(next));
  await vi.advanceTimersByTimeAsync(110);
  const remembered = atlasState.track;
  pendingTrails.set(String(current.id), remembered);
  behind();
  assert.deepEqual(g.lineTo.mock.calls, [[3, 6]]);
  g.lineTo.mockClear();

  http.mockResolvedValueOnce(Response.json({ ...next, id: current.id + 1, frame: 3 }));
  await vi.advanceTimersByTimeAsync(110);
  http.mockResolvedValueOnce(Response.json({ ...next, frame: 4 }));
  await vi.advanceTimersByTimeAsync(110);
  assert.equal(atlasState.track, remembered);
  behind();
  assert.deepEqual(g.lineTo.mock.calls, []);
  $('trail').value = 'whole';
  behind();
  assert.deepEqual(g.lineTo.mock.calls, [[3, 6]]);
});

test('each Cartography passage emitted by Atlas.Links keeps the hero connected and draws the right pair', async () => {
  const kinds = ['grill', 'rope', 'ladder', 'portal', 'other'];
  const links = kinds.map((kind, i) => [20 + i, 40, 24 + i, 44, kind]);
  const { behind, http } = await start({ ...current, links });
  assert.deepEqual(atlasState.live?.links, links);
  assert.equal($('linkCount').textContent, '5');
  $('trail').value = 'off';
  behind();
  assert.equal(g.lineTo.mock.calls.length, 5);
  assert.deepEqual(g.moveTo.mock.calls[0], [0.25, -0.25]);
  assert.deepEqual(g.lineTo.mock.calls[4], [4.25, -2.25]);
  for (const link of [
    [1, 2, 3, 4],
    [1, '2', 3, 4, 'rope'],
    [1, 2, 3, 4, 'unknown'],
  ]) {
    http.mockResolvedValueOnce(Response.json({ ...current, links: [link] }));
    await vi.advanceTimersByTimeAsync(atlasState.live ? 110 : 950);
    assert.equal(atlasState.live, null);
  }
});

test('an idle hero pauses, then a new frame recovers without another request for permission', async () => {
  const { http } = await start(current);
  await vi.advanceTimersByTimeAsync(3520);
  assert.equal($('status').textContent, 'Game paused');
  assert.equal(atlasState.live, null);
  assert.equal($('loc').disabled, true);
  assert.equal($('resetTrack').disabled, true);
  assert.equal($('follow').disabled, false);
  assert.equal($('autoTier').disabled, false);
  http.mockResolvedValueOnce(Response.json({ ...current, frame: 2 }));
  await vi.advanceTimersByTimeAsync(950);
  assert.equal($('status').textContent, 'LIVE · Tier 1');
  assert.equal(atlasState.profile, '7');
  assert.equal($('loc').disabled, false);
  assert.equal($('resetTrack').disabled, false);
  http.mockResolvedValueOnce(Response.json({ live: false }));
  await vi.advanceTimersByTimeAsync(110);
  assert.equal($('status').textContent, 'Waiting for hero');
  assert.equal($('status').title, '');
});

test('partial telemetry cannot render undefined stats or leave invalid links for the next draw', async () => {
  const { http } = await start(current);
  http.mockResolvedValueOnce(Response.json({ ...current, frame: 2, hp: undefined, maxHp: undefined }));
  await vi.advanceTimersByTimeAsync(110);
  assert.equal($('status').textContent, 'LIVE · Tier 1');
  assert.equal($('liveDetails').disabled, true);
  for (const id of ['liveHp', 'liveSp', 'liveKills', 'liveSecrets', 'liveLocks', 'liveArtifacts'])
    assert.equal($(id).textContent, '');
  http.mockResolvedValueOnce(Response.json({ ...current, frame: 3, links: [null] }));
  await vi.advanceTimersByTimeAsync(110);
  assert.equal($('status').textContent, 'Game disconnected');
  assert.equal(atlasState.live, null);
});

test('enabled layers stop reporting pending loot when the hero goes offline', async () => {
  enabled.add(20);
  const { http } = await start({ ...current, lootRev: null });
  assert.equal($('lootStatus').hidden, false);
  http.mockResolvedValueOnce(Response.json({ live: false }));
  await vi.advanceTimersByTimeAsync(110);
  assert.equal($('lootStatus').hidden, true);
  assert.equal(replaceLoot.mock.calls.length, 0);
});

test('a state read completing after its abort deadline cannot restore stale coordinates', async () => {
  const { http } = await start(current);
  http.mockImplementationOnce(
    (_path, init) =>
      new Promise<Response>((resolve) => {
        init?.signal?.addEventListener('abort', () => resolve(Response.json({ ...current, frame: 2, x: 123 })));
      }),
  );
  await vi.advanceTimersByTimeAsync(1910);
  assert.equal($('status').textContent, 'Game disconnected');
  assert.equal($('status').title, '');
  assert.equal(atlasState.live, null);
});

test('an ended Live tab with no progress asks for pairing again, including when storage is blocked', async () => {
  hostedTab(true, true);
  const { browser, http } = await start(null);
  const reconnect = 'Confirm the connection again on the mod page.';
  for (const blocked of [false, true]) {
    if (blocked)
      backup.mockImplementationOnce(() => {
        throw Error('Storage denied');
      });
    hint.textContent = '';
    browser.dispatchEvent(new Event('atlas-disconnected'));
    assert.equal(hint.textContent, reconnect);
    assert.equal($('liveHelp').hidden, false);
  }
  assert.equal(http.mock.calls.length, 0);
});

test('a reloaded Live tab with saved progress offers a backup even before a hero is known', async () => {
  hostedTab(true, true);
  const { browser } = await start(null);
  backup.mockReturnValueOnce({ entries: [['sid-live04.7.done', { '0_1': true }]] });
  browser.dispatchEvent(new Event('atlas-disconnected'));
  assert.match(hint.textContent, /Download a backup/);
});

test('clearing the trail never suppresses the backup hint on connection failure or disconnect', async () => {
  hostedTab(true);
  const { browser, http } = await start(current);
  assert.equal(atlasState.profile, '7');
  atlasState.track = [];
  http.mockResolvedValueOnce(new Response(null, { status: 503 }));
  await vi.advanceTimersByTimeAsync(110);
  assert.equal($('liveHelp').hidden, false);
  assert.match(hint.textContent, /Download a backup/);
  await vi.advanceTimersByTimeAsync(950);
  assert.equal($('liveHelp').hidden, true);
  atlasState.track = [];
  hostedTab(true, true);
  hint.textContent = '';
  browser.dispatchEvent(new Event('atlas-disconnected'));
  assert.match(hint.textContent, /Download a backup/);
  assert.equal(backup.mock.calls.length, 0);
});

test('a late state timer retries once without closing the hero or accepting stale data', async () => {
  const { http } = await start(current);
  const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
  const delayed: typeof fetch = (_, options) =>
    new Promise((resolve) => {
      options?.signal?.addEventListener('abort', () => resolve(Response.json({ ...current, id: 9 })));
    });
  try {
    http.mockImplementationOnce(delayed).mockResolvedValueOnce(Response.json({ ...current, frame: 2 }));
    await vi.advanceTimersByTimeAsync(110);
    clock.mockReturnValue(2200);
    await vi.advanceTimersToNextTimerAsync();
    assert.equal(atlasState.live?.frame, 2);
    assert.equal(atlasState.profile, '7');

    // A second late timeout must not keep a disconnected game on screen.
    http.mockImplementationOnce(delayed).mockImplementationOnce(delayed);
    await vi.advanceTimersByTimeAsync(110);
    clock.mockReturnValue(4400);
    await vi.advanceTimersToNextTimerAsync();
    assert.equal(atlasState.live?.frame, 2);
    clock.mockReturnValue(6600);
    await vi.advanceTimersToNextTimerAsync();
    assert.equal(atlasState.live, null);
    assert.equal($('status').textContent, 'Game disconnected');
    assert.equal(http.mock.calls.length, 5);
  } finally {
    clock.mockRestore();
  }
});

test('a state reply preceding an overdue timer cannot switch heroes', async () => {
  const { http } = await start(current);
  const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
  try {
    http
      .mockImplementationOnce(() => {
        clock.mockReturnValue(1810);
        return Promise.resolve(Response.json({ ...current, id: 9 }));
      })
      .mockResolvedValueOnce(Response.json({ ...current, frame: 2 }));
    await vi.advanceTimersByTimeAsync(110);
    assert.equal(atlasState.profile, '7');
    assert.equal(atlasState.live?.frame, 2);
    assert.equal(http.mock.calls.length, 3);
  } finally {
    clock.mockRestore();
  }
});
