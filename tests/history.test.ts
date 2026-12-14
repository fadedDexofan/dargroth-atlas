import type * as comparison from '#atlas/comparison';
import type * as stats from '#atlas/frame-stats';
import type * as markers from '#atlas/markers';
import type * as gestures from '#atlas/gestures';
import { test, vi, type TestContext } from 'vitest';
import assert from 'node:assert/strict';
import { containers, rasterContext } from '#tests/geometry-fixture';
import type { Pixel } from '#atlas/comparison';
import type { Row } from '#atlas/map-layers';
import { registerHooks } from 'node:module';

// These tests can be replayed against the original modules without checking
// out an old app. Each title starts with the fixing commit (see tests/README.md).
function install(t: TestContext, stubs: Record<string, unknown>) {
  for (const [key, stub] of Object.entries(stubs)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value: stub });
    t.onTestFinished(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
}

// Only the module under test sees these browser substitutes. The nearest
// badge calculation lives in comparison.js and has to run in the original.
type Fixture = {
  gestures: { initGestures: typeof gestures.initGestures; c: EventTarget };
  markers: {
    pick: typeof markers.pick;
    selected: Error;
    poi: Row[][];
    atlasState: { inspected?: Row; bins: { u: number; v: number; rows: Row[] }[] };
  };
};

async function isolate<Name extends keyof Fixture>(t: TestContext, name: Name, source: string) {
  const target = new URL(import.meta.resolve('#atlas/' + name));
  target.searchParams.set('case', t.task.name);
  const fixture = 'data:text/javascript,' + encodeURIComponent(source) + '#' + encodeURIComponent(t.task.name);
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (context.parentURL === target.href && specifier !== './comparison.js')
        return { shortCircuit: true, url: fixture };

      return next(specifier, context);
    },
  });
  t.onTestFinished(() => hooks.deregister());

  const stub: unknown = await import(fixture);
  const subject: unknown = await import(target.href);
  assert.ok(stub && typeof stub === 'object' && subject && typeof subject === 'object');
  return { ...stub, ...subject } as Fixture[Name];
}

test('fdcedf9 a map tap cancels the follow-up touch action', async (t) => {
  const { initGestures, c } = await isolate(
    t,
    'gestures',
    `
    export const c = new EventTarget(), $ = () => ({});
    export let atlasState, fingers, dist, translate, build, fit, zoom,
      world, focus, draw, paint, project, routeHit, pick, save;
  `,
  );
  initGestures();
  const tap = new Event('touchend', { cancelable: true });
  c.dispatchEvent(tap);
  assert.ok(tap.defaultPrevented, 'a second click could reach the route sheet');
});

async function picker(t: TestContext) {
  install(t, { window: new EventTarget() });
  const { pick, atlasState, poi, selected } = await isolate(
    t,
    'markers',
    `
    export const selected = new Error('stop before rendering the selection card');
    export const standalone = true;
    export const panel = { classList: { add() {} } }, info = { replaceChildren() {throw selected;} };
    export const $ = () => ({ checked: true }), enabled = new Set([1,10]);
    export const atlasState = { tier: 0, zoom: 5, pressPoint: [0,0], bins: [] };
    export const dist = ([u,v], [x,y]) => Math.hypot(u-x,v-y), project = (x,y) => [x,y];
    export const layerSets = {}, poi = [[]], groupAvailable = () => true, isLiveGroup = () => false;
    export let decorate, pointKeys, describe, layerOrder, groundItems, containerLoot, liveCreatures,
      refreshStack, linkButtons, sceneLayers, outline, translate, compass, cycle, g, rr, draw, build,
      focus, routeUI, layoutPoints, paintPoints, groups, pointInfo, poiRevision, linkedPoints, interactionIndex;
  `,
  );
  const door: Row = [1, 0, 0, 0, 'Door', 0, 1, '', '', 77];
  const action: Row = [10, 0, 0, 0, 'Quest', 0, 1, '', '', 77];
  poi[0].push(door, action);

  return {
    door,
    action,
    bins: atlasState.bins,
    choose(this: void, ...args: Parameters<typeof pick>): Row | undefined {
      atlasState.inspected = undefined;
      assert.throws(
        () => pick(...args),
        (e) => e === selected,
      );

      return atlasState.inspected;
    },
  };
}

test('32655c6 a quest and a door sharing an ID can each be selected', async (t) => {
  const { choose, door, action } = await picker(t);
  for (const row of [action, door]) assert.equal(choose(row[9], row[0]), row);
});

test('c8ba86b a tap in overlapping badges picks the nearer center regardless of order', async (t) => {
  const { choose, door, action, bins } = await picker(t);
  bins.push({ u: -13, v: 0, rows: [door] }, { u: 9, v: 0, rows: [action] });
  assert.equal(choose(), action);
  bins.reverse();
  assert.equal(choose(), action);
});

test('a477f65 every upright chest has metal above its wooden crown', async () => {
  const { containerBatches } = await import('#atlas/containers');
  for (let tier = 1; tier <= 4; tier++) {
    const rows = containers(tier);
    const upright = rows.filter(([, kind, m]) => kind === 'chest' && !m[4] && m[5] === 1000 && !m[6]);
    assert.ok(upright.length, 'no upright chests on tier ' + tier);
    for (const row of upright) {
      const parts = [...containerBatches([row])];
      const peak = (materials: number[]) =>
        Math.max(
          ...parts.filter((p) => materials.includes(p.material)).flatMap((p) => p.xyz.filter((_, i) => i % 3 === 1)),
        );
      const clearance = peak([10, 11]) - peak([9]);
      assert.ok(Number.isFinite(clearance) && clearance > 0.002, 'clearance ' + clearance + ' on chest ' + row[0]);
    }
  }
});

function drawTargets(pair: typeof comparison, ends: Pixel[], controls: number[][] = []) {
  const targets: Parameters<typeof pair.drawPair>[4] = [];
  const ctx = rasterContext(320, 460);
  const points = ends.map(([u, v]) => ({ u, v, h: 0 }));
  // The previous drawPair calculated label positions internally.
  const labels = pair.placePair?.(ends, 320, 460, controls);
  pair.drawPair(ctx, points[0], points[1], (u, v) => [u, v], targets, labels);
  assert.deepEqual(
    targets.map((target) => target.items),
    points.map((p) => [p]),
  );

  return targets.map((target) => {
    assert.ok(typeof target.radius === 'number');
    return { ...target, radius: target.radius };
  });
}

test('eeead8d close pairs stay tappable when B projects left of A', async () => {
  const pair = await import('#atlas/comparison');
  for (let gap = 1; gap < 48; gap++) {
    const [a, b] = drawTargets(pair, [
      [160, 180],
      [160 - gap, 180],
    ]);
    assert.ok(a.x - b.x >= a.radius + b.radius, 'reversed or overlapping pair at gap ' + gap);
  }
});

test('eeead8d visible targets stay on the canvas and outside toolbar exclusions', async () => {
  const pair = await import('#atlas/comparison');
  const control = [0, 120, 0, 76];
  for (const corner of [
    [0, 0],
    [320, 0],
    [0, 460],
    [320, 460],
    [70, 45],
  ] satisfies Pixel[]) {
    const [a, b] = drawTargets(pair, [corner, [160, 230]], [control]);
    assert.ok(a.x >= a.radius && a.x <= 320 - a.radius, 'horizontal clipping at ' + corner);
    assert.ok(a.y >= a.radius && a.y <= 460 - a.radius, 'vertical clipping at ' + corner);
    assert.ok(a.x > control[1] || a.y > control[3], 'toolbar overlap at ' + corner);
    assert.deepEqual([b.x, b.y], [160, 230]);
  }
});

test('7ffbe6b toggling one layer category preserves every other partial selection', async () => {
  const { sceneLayers } = await import('#atlas/interactions');
  const categories = [[1, 2, 3, 5, 6, 11, 12, 13, 14, 21], [4], [9, 22, 23], [8], [7, 15]];
  for (const [index, ids] of categories.entries()) {
    for (const group of categories.flat()) {
      for (const show of [true, false]) {
        const options = Array<boolean | undefined>(5);
        options[index] = show;
        const selected = new Set([group]);
        const expected = new Set(ids.includes(group) ? [] : selected);
        if (show) for (const id of ids) expected.add(id);
        assert.deepEqual(sceneLayers(selected, ...options), expected, JSON.stringify({ index, group, show }));
        assert.deepEqual(selected, new Set([group]));
      }
    }
  }
});

test('b4b4a8d a slow, continuous probe still reports a finite reading', async () => {
  const { frameMeter } = await import('#atlas/frame-stats');
  for (const delay of [1200, 1500, 2000, 2001, 5000]) {
    const sample = frameMeter();
    sample(0, true);
    assert.equal(sample(delay, true), delay > 2000 ? '<1' : '1');
    assert.equal(sample(2 * delay), '—');
  }
});

function instrumentBadge(t: TestContext) {
  const value = { textContent: '' };
  const stubs = {
    localStorage: { getItem: () => '1' },
    document: {
      createElement(tag: string) {
        if (tag === 'canvas') return Object.assign(new EventTarget(), { after() {} });
        return tag === 'strong' ? value : { dataset: {}, remove() {}, append() {} };
      },
      querySelectorAll: () => [],
      addEventListener() {},
    },
  };
  install(t, stubs);

  return value;
}

for (const scenario of ['streaming', 'idle']) {
  test('b4b4a8d a stationary scene keeps its measurement during ' + scenario, async (t) => {
    const { initFrameStats, recordFrame } = (await import(
      import.meta.resolve('#atlas/frame-stats') + '?' + scenario
    )) as typeof stats;
    const value = instrumentBadge(t);
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    t.onTestFinished(() => {
      vi.useRealTimers();
    });
    const canvas = document.createElement('canvas');
    initFrameStats('enabled');
    const draw = (ms: number) => recordFrame(canvas, 'WebGL 2', ms, [0, 0, 0]);
    for (let i = 0; i <= 33; i++) draw(i * 16);
    assert.equal(value.textContent, '63 FPS');
    if (scenario === 'streaming') {
      for (const ms of [720, 920, 1120, 1320]) draw(ms);
    } else {
      vi.advanceTimersByTime(3000);
    }

    assert.equal(value.textContent, '63 FPS', scenario);
  });
}

// Exercise each input field on an otherwise complete request. In a combined
// malformed-input test, an earlier trap can mask later defects in old binaries.
test('afda1b5 material IDs must fit in the low byte of a picking tag', async () => {
  const { createCore } = await import('#atlas/core');
  const core = createCore();
  for (const kind of [255, 256, 257, 65535, 0xffffffff, 0]) {
    const ptr = core.mesh_input(13);
    const words = new Uint32Array(core.memory.buffer, ptr, 13);
    new Float32Array(words.buffer, ptr, 9).set([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    words.set([0, 1, 2, kind], 9);
    assert.equal(core.mesh_vertices(9, 4) !== 0, kind <= 255, 'material ' + kind);
  }
});

test('afda1b5 positive finite scale is required even with valid dimensions', async () => {
  const { createCore } = await import('#atlas/core');
  const core = createCore();
  for (const scale of [1, 0, -1, NaN, Infinity, -Infinity, 0.25]) {
    const frame = core.begin_frame(2, 3, 10, scale, 1, 1, 1, 0, 1, 0, 0, 0, 0, 0);
    assert.equal(frame !== 0, Number.isFinite(scale) && scale > 0, 'scale ' + scale);
  }
});

test('afda1b5 inclusive triangle bounds stay inside the frame', async () => {
  const { createCore } = await import('#atlas/core');
  const core = createCore();
  assert.notEqual(core.begin_frame(2, 3, 10, 1, 1, 1, 1, 0, 1, 0, 0, 0, 0, 0), 0);
  const draw = (...box: [number, number, number, number]) =>
    core.triangle(...box, 0, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 2, 0);
  for (const box of [
    [0, 2, 0, 1],
    [0, 1, 0, 3],
    [1, 0, 0, 1],
    [0, 1, 2, 1],
  ] satisfies [number, number, number, number][]) {
    assert.equal(draw(...box), 0, String(box));
  }

  assert.equal(draw(0, 1, 0, 2), 1);
});

test('afda1b5 an oversized ray batch is an error distinct from a miss', async () => {
  const { createCore } = await import('#atlas/core');
  const core = createCore();
  const cast = (count: number) => core.ray_cast(count, 0, 0, 0, 0, 0, 1, 0, 10, 1, 0);
  for (const count of [core.ray_batch() + 1, 2 * core.ray_batch(), 0xffffffff]) {
    assert.equal(cast(count), -2, 'count ' + count);
  }

  assert.equal(cast(0), -1);
});
