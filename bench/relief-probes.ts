import type { Point } from '../src/relief.js';
import type { Pixel } from '../src/comparison.js';

type Hit = { x: number; y: number; items: [Point, ...Point[]]; anchor?: Pixel; radius?: number };

declare global {
  interface Window {
    readTargets: () => Hit[];
    pose: () => [number, number, number, number, number];
    sample: [number, number] | null;
    order: { icons: boolean; crossed: boolean };
    noteCosts: number[];
    firstPaint: number | null;
  }
}

export const resetCosts = () => {
  window.noteCosts = [];
};
export const firstCost = () => {
  const first = window.noteCosts[0];
  window.noteCosts = [];
  return first;
};
export const noteCosts = () => window.noteCosts;
export const readHitTargets = () => window.readTargets();
export const notesReady = () => window.readTargets().some((t) => t.items[0].note);
export const surfaceImage = (canvas: HTMLCanvasElement) => canvas.toDataURL();
export const resetPaint = () => {
  window.firstPaint = null;
};
export const paintReady = () => window.firstPaint != null;
export const firstPaint = () => window.firstPaint;

export const reliefTrace = async (arg: number | { frames: number; overview: boolean }) => {
  const { frames, overview } = typeof arg === 'number' ? { frames: arg, overview: false } : arg;
  const c = document.querySelector<HTMLCanvasElement>('#terrain'),
    tick = () => new Promise<number>(requestAnimationFrame);
  if (!c?.onpointerdown || !c.onpointermove || !c.onwheel || !c.onpointercancel) throw Error('Missing relief controls');
  const sample = () => window.sample;
  const out: Record<string, number[][]> = {},
    startX = c.clientWidth < 450 ? 180 : 450;
  for (const part of ['turn', 'pan', 'zoom']) {
    const stats = [];
    if (overview) {
      const home = document.getElementById('home3');
      if (!home) throw Error('Missing home button');
      home.click();
      await tick();
      await new Promise((r) => setTimeout(r, 250));
    }
    await tick();
    let prev = performance.now();
    c.setPointerCapture = () => {};
    c.onpointerdown(new PointerEvent('pointerdown', { pointerId: 1, button: 0, clientX: startX, clientY: 350 }));
    for (let j = 1; j <= frames; j++) {
      window.sample = null;
      // Keep the camera in the room on long traces and reverse before saturating zoom.
      const wave = overview ? 8 : 16,
        i = frames <= 16 ? j : wave - Math.abs((j % (2 * wave)) - wave);
      if (part === 'zoom')
        c.onwheel(
          new WheelEvent('wheel', {
            deltaY: (frames <= 16 ? j <= frames / 2 : (j - 1) % (wave * 2) < wave) ? -45 : 45,
            clientX: startX + 20,
            clientY: 310,
          }),
        );
      else
        c.onpointermove(
          new PointerEvent('pointermove', {
            pointerId: 1,
            buttons: 1,
            shiftKey: part === 'pan',
            clientX: startX + i * 7,
            clientY: 350 + i * 2,
          }),
        );
      await tick();
      const now = performance.now();
      const painted = sample();
      if (!painted) throw Error('frame not painted');
      stats.push([...painted, now - prev, ...window.pose()]);
      prev = now;
    }
    c.onpointercancel(new PointerEvent('pointercancel', { pointerId: 1 }));
    out[part] = stats;
  }
  return out;
};

export const placeNotes = async ([tier, count, allLayers]: [number, number, boolean]) => {
  const { atlasState, enabled } = await import('./src/ui.js');
  const { poi } = await import('./src/catalog.js');
  if (allLayers) {
    // Groups 19 and 20 require a running game.
    for (let j = 0; j < 24; j++) if (j !== 19 && j !== 20) enabled.add(j);
    const groups = document.getElementById('groups');
    if (!groups) throw Error('Missing layer controls');
    groups.dispatchEvent(new Event('change'));
  }
  const rows = poi[tier];
  if (!rows) throw Error('Missing tier ' + tier);
  atlasState.notes = Array.from({ length: count }, (_, i) => {
    const row = rows[Math.floor((i * rows.length) / count)];
    if (!row) throw Error('Empty tier ' + tier);
    return [tier, row[1], row[2], 'Mark ' + i];
  });
};

export const zoomLimits = async () => {
  const c = document.querySelector<HTMLCanvasElement>('#terrain'),
    tick = () => new Promise<number>(requestAnimationFrame);
  for (const dir of [1, -1]) {
    const wheel = async (deltaY: number) => {
      if (!c?.onwheel) throw Error('Missing relief controls');
      window.sample = null;
      c.onwheel(new WheelEvent('wheel', { deltaY, clientX: 190, clientY: 250 }));
      await tick();
      return window.pose()[2];
    };
    const limit = await wheel(dir * 15000);
    await new Promise((r) => setTimeout(r, 300));
    if (limit !== (dir === 1 ? 0.22 : 160) || (await wheel(dir * 12)) !== limit || window.sample) return false;
    if ((await wheel(-dir * 12)) === limit || !window.sample) return false;
  }
  return true;
};

export const rendererInfo = () => {
  const gl = document.querySelector<HTMLCanvasElement>('#reliefGround')?.getContext('webgl2');
  if (!gl) return 'wasm';
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name: unknown = gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
  if (typeof name !== 'string') throw Error('Missing WebGL renderer');
  return name;
};

export const traceMarkers = () => {
  const c = document.querySelector<HTMLCanvasElement>('#terrain')?.getContext('2d');
  if (!c) throw Error('Missing marker canvas');
  for (const op of ['stroke', 'clearRect', 'fillText', 'drawImage'] as const) {
    const original = c[op];
    Object.defineProperty(c, op, {
      configurable: true,
      writable: true,
      value: (...args: unknown[]) => {
        if (op === 'clearRect') window.order = { icons: false, crossed: false };
        if (op === 'fillText' || (op === 'drawImage' && args.length === 9)) window.order.icons = true;
        if (
          op === 'stroke' &&
          typeof c.strokeStyle === 'string' &&
          ['#f2d299', '#ffe4a5'].includes(c.strokeStyle) &&
          window.order.icons
        )
          window.order.crossed = true;
        Reflect.apply(original, c, args);
      },
    });
  }
};

export const checkTargets = async () => {
  const { reliefHit } = await import('./src/interiors.js');
  const t = window.readTargets(),
    c = document.querySelector<HTMLCanvasElement>('#terrain')?.getBoundingClientRect();
  if (!c) throw Error('Missing terrain');
  const missed = t.filter((a) => reliefHit(t, a.x, a.y) !== a).length;
  const blocked = t.filter((a) =>
    ['scale3', 'pitch3'].some((id) => {
      const box = document.getElementById(id)?.getBoundingClientRect();
      if (!box) throw Error('Missing ' + id);
      const x = a.x + c.left,
        y = a.y + c.top;
      return (
        box.width && Math.hypot(Math.max(box.left - x, 0, x - box.right), Math.max(box.top - y, 0, y - box.bottom)) < 12
      );
    }),
  ).length;
  const notes = t.filter((a) => a.items[0].note);
  const names = notes
    .flatMap((a) =>
      a.items.map((p) => {
        if (!p.title) throw Error('Missing note title');
        return p.title;
      }),
    )
    .sort();
  const points = t.filter((a) => !a.items[0].note);
  const overlaps = notes.filter((a) => t.some((b) => b !== a && Math.hypot(a.x - b.x, a.y - b.y) < 24)).length;
  const target = notes.reduce((a, b) => (a.items.length >= b.items.length ? a : b));
  return {
    points,
    names,
    missed,
    overlaps,
    blocked,
    order: window.order,
    click: [target.x + c.left, target.y + c.top],
    titles: target.items.map((a) => a.title),
  };
};

export const cycle = () => {
  const canvas = document.getElementById('terrain');
  const more = document.getElementById('more3'),
    title = document.getElementById('object3');
  if (!canvas?.onpointerdown || !canvas.onpointerup || !more || !title) throw Error('Missing marker controls');
  for (const { x, y, items } of window.readTargets()) {
    if (!items[0].note || items.length < 2) continue;
    const event = Object.defineProperties(new PointerEvent('pointerdown', { pointerId: 1, button: 0 }), {
      offsetX: { value: x },
      offsetY: { value: y },
    });
    canvas.onpointerdown(event);
    canvas.onpointerup(event);
    for (const item of items) {
      if (title.textContent !== item.title || more.hidden) throw Error('Cannot reach ' + item.title);
      more.click();
    }
    if (title.textContent !== items[0].title) throw Error('Counter did not wrap');
  }
};

export const readTitles = (count: number) => {
  const more = document.getElementById('more3'),
    title = document.getElementById('object3');
  if (!more || !title) throw Error('Missing marker controls');
  return Array.from({ length: count }, (_, index) => {
    if (index) {
      if (more.hidden) throw Error('Cannot reach next marker');
      more.click();
    }
    return title.textContent;
  });
};

export const pan = async (gpu: boolean) => {
  const { reliefHit } = await import('./src/interiors.js');
  const c = document.querySelector<HTMLCanvasElement>('#terrain'),
    frame = () => new Promise<number>(requestAnimationFrame);
  if (!c?.onpointerdown || !c.onpointermove || !c.onpointerup) throw Error('Missing relief controls');
  const ground = document.querySelector<HTMLCanvasElement>('#reliefGround'),
    r = c.getBoundingClientRect();
  const gl = ground?.getContext('webgl2');
  if (!!gl !== gpu) throw Error('Unexpected terrain renderer');
  let renders = 0,
    reads = 0,
    reused = 0,
    last: Map<string, Pixel> | null = null,
    jumps = 0,
    wrong = 0,
    covered = 0;
  const history: { points: (string | number)[][]; notes: string[] }[] = [];
  if (gl) {
    for (const name of ['drawArrays', 'readPixels'] as const) {
      const orig = gl[name];
      Object.defineProperty(gl, name, {
        writable: true,
        configurable: true,
        value: (...args: unknown[]) => {
          if (name === 'readPixels') reads++;
          else if (args[2] === 3) renders++;
          Reflect.apply(orig, gl, args);
        },
      });
    }
  }
  const key = (t: Hit) => JSON.stringify(t.items.map((i) => (i.note ? i.title : [i.step, i.group, i.id])));
  const check = (dx: number) => {
    const targets = window.readTargets(),
      now = new Map<string, Pixel>();
    for (const t of targets) {
      if (reliefHit(targets, t.x, t.y) !== t) wrong++;
      if (document.elementFromPoint(t.x + r.left, t.y + r.top) !== c) covered++;
      if (!t.items[0].note) continue;
      const k = key(t),
        prev = last?.get(k);
      now.set(k, [t.x, t.y]);
      if (!prev) continue;
      const x = prev[0] + dx,
        y = prev[1];
      // Only count jumps where the previous spot is still free, including
      // space for the ruler and controls. Restrict this to the open interior.
      if (
        x > 46 &&
        x < r.width - 46 &&
        y > 88 &&
        y < r.height - 88 &&
        Math.hypot(t.x - x, t.y - y) > 5 &&
        !targets.some((b) => b !== t && Math.hypot(b.x - x, b.y - y) < 31)
      )
        jumps++;
    }
    last = now;
    const points = targets.filter((t) => !t.items[0].note).map((t) => [key(t), t.x, t.y]);
    // A note can change groups at an edge. Its unique fixture title must
    // still occur exactly once in the frame whenever its anchor is visible.
    const notes = targets
      .filter((t) => t.items[0].note)
      .flatMap((t) =>
        t.items.map((i) => {
          if (!i.title) throw Error('Missing note title');
          return i.title;
        }),
      )
      .sort();
    if (new Set(notes).size !== notes.length) throw Error('Duplicate note');
    history.push({ points, notes });
  };
  const ev = (d: number) =>
    new PointerEvent('pointermove', {
      clientX: 180 + d,
      clientY: 350,
      pointerId: 1,
      button: 0,
      buttons: 1,
      shiftKey: true,
    });
  // Log each terrain redraw separately from the deterministic marker history.
  // A delayed RAF can straddle the 180 ms settle timeout in relief.motion.
  const moves: number[] = [];
  const redraws: { move: number; ms: number; padded: boolean }[] = [];
  check(0);
  c.onpointerdown(ev(0));
  let prior = 0,
    rect = ground?.getBoundingClientRect();
  for (const d of [7, 14, 21, 28, 35, 42, 49, 56, 49, 42, 35, 28, 21, 14, 7, 0]) {
    const before = renders,
      started = performance.now();
    c.onpointermove(ev(d));
    await frame();
    const elapsed = performance.now() - started;
    moves.push(elapsed);
    check(d - prior);
    if (gl) {
      if (!ground || !rect) throw Error('Missing terrain canvas');
      const next = ground.getBoundingClientRect();
      if (next.left > r.left + 1 || next.right < r.right - 1 || next.top > r.top + 1 || next.bottom < r.bottom - 1)
        throw Error('Terrain no longer covers viewport');
      if (renders === before) {
        if (Math.abs(next.left - rect.left - d + prior) > 0.05) throw Error('Stale terrain');
        reused++;
      } else {
        redraws.push({ move: moves.length, ms: Math.round(elapsed), padded: !!ground.style.transform });
      }
      rect = next;
    }
    prior = d;
  }
  c.onpointerup(ev(0));
  if (reads) throw Error('GPU readback while moving');
  const target =
    window.readTargets().find((t) => t.items[0].note) ?? window.readTargets().find((t) => t.items[0].step != null);
  if (!target) throw Error('No test target');
  const tap = Object.defineProperties(new PointerEvent('pointerdown', { pointerId: 1, button: 0 }), {
    offsetX: { value: target.x },
    offsetY: { value: target.y },
  });
  c.onpointerdown(tap);
  c.onpointerup(tap);
  if (document.querySelector('#object3')?.textContent !== target.items[0].title) wrong++;
  await new Promise((r) => setTimeout(r, 350));
  await frame();
  check(0);
  if (gl && (!ground || ground.width < r.width)) throw Error('Preview remained after settling');
  for (const name of ['drawArrays', 'readPixels']) if (gl) Reflect.deleteProperty(gl, name);
  return {
    wrong,
    covered,
    jumps,
    reused,
    history,
    maxMoveMs: Math.round(Math.max(...moves)),
    movesOver180ms: moves.filter((ms) => ms >= 180).length,
    redraws,
  };
};

export const checkCut = async () => {
  const slider = document.querySelector('#cut');
  if (!(slider instanceof HTMLInputElement)) throw Error('Missing height control');
  const markers = () => window.readTargets().flatMap((t) => t.items.filter((i) => i.row));
  const change = async (value: number | string) => {
    slider.value = String(value);
    slider.dispatchEvent(new Event('input'));
    await new Promise<number>(requestAnimationFrame);
  };
  const ids = () =>
    markers()
      .map((i) => i.id)
      .sort((a, b) => (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0));
  const original = slider.value,
    before = ids();
  if (!before.length) throw Error('Expected game markers');
  await change(-16);
  if (markers().some((i) => i.h > -16)) throw Error('Stale marker above cut');
  await change(original);
  if (JSON.stringify(before) !== JSON.stringify(ids())) throw Error('Markers missing after restoring height');
};
