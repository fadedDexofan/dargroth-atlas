// Injected as a classic script before the page loads. Keep its dynamic imports relative to the site.
import type { Row } from '#atlas/map-layers';

type Sample = Record<string, number>;
type TimerExtension = { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number };
type CameraReport = {
  cx: number;
  cz: number;
  rows: number;
  samples: Sample[][];
  initialHeap: number | undefined;
  cold?: number;
  start?: string | null;
  warm?: number;
  renderer?: string;
  longTasks?: number[][];
  heap?: number | undefined;
  summary?: Record<string, number[]>;
  submitted?: number;
  skipped?: number;
  submittedSummary?: Record<string, number[]>;
  elapsed?: number;
  rooms?: number[][];
};

function heap() {
  if (!('memory' in performance)) return;
  const memory = performance.memory;
  if (memory && typeof memory === 'object' && 'usedJSHeapSize' in memory && typeof memory.usedJSHeapSize === 'number')
    return memory.usedJSHeapSize;
}

function timerExtension(value: unknown): value is TimerExtension {
  return (
    !!value &&
    typeof value === 'object' &&
    'TIME_ELAPSED_EXT' in value &&
    typeof value.TIME_ELAPSED_EXT === 'number' &&
    'GPU_DISJOINT_EXT' in value &&
    typeof value.GPU_DISJOINT_EXT === 'number'
  );
}

const host: Window & { bench?: Sample | null } = window;
const glp = WebGL2RenderingContext.prototype;
for (const name of ['drawElements', 'drawArrays', 'bufferData', 'bufferSubData'] as const) {
  const fn = glp[name];
  const measured = function (this: WebGL2RenderingContext, ...args: unknown[]) {
    const b = host.bench;
    if (b) {
      if (name.startsWith('draw')) {
        b.calls = (b.calls ?? 0) + 1;
        if (args[0] === this.TRIANGLES)
          b.triangles = (b.triangles ?? 0) + Number(name === 'drawElements' ? args[1] : args[2]) / 3;
      } else b.uploads = (b.uploads ?? 0) + 1;
    }

    Reflect.apply(fn, this, args);
  };
  Object.defineProperty(glp, name, { value: measured });
}

const longTasks: number[][] = [];
new PerformanceObserver((l) => longTasks.push(...l.getEntries().map((e) => [e.startTime, e.duration]))).observe({
  type: 'longtask',
});
const tick = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
function id(key: string) {
  const element = document.getElementById(key);
  if (!element) throw Error('Missing control ' + key);
  return element;
}

function input(key: string) {
  const element = id(key);
  if (!(element instanceof HTMLInputElement)) throw Error('Expected input ' + key);
  return element;
}

function stats(records: Sample[]) {
  const result: Record<string, number[]> = {};
  for (const k of new Set(records.flatMap(Object.keys))) {
    const a = records
      .map((r) => r[k])
      .filter((value): value is number => Number.isFinite(value))
      .sort((x, y) => x - y);
    if (a.length)
      result[k] = [0.5, 0.95, 0.99].map((p) => {
        const value = a[Math.ceil(p * a.length) - 1];
        if (value === undefined) throw Error('Missing sample for ' + k);
        return +value.toFixed(3);
      });
  }

  return result;
}

async function runBench(mode: string, tier: number, runs: number, frames: number, extra: boolean, live: boolean) {
  const { atlasState: s, enabled } = await import('./src/ui.js');
  const { poi } = await import('./src/catalog.js');
  const map = await import('./src/map.js');
  const rows = poi[tier]?.filter((r) => r[0] < 16);
  if (!rows?.length) throw Error('No points for tier ' + (tier + 1));
  const density = (p: Row) =>
    rows.reduce((n, r) => n + Number(Math.abs(r[1] - p[1]) < 30 && Math.abs(r[2] - p[2]) < 24), 0);
  const ranked = rows.map((row) => ({ row, count: density(row) })).sort((a, b) => b.count - a.count);
  const centre = ranked[0];
  if (!centre) throw Error('Missing benchmark centre');
  const [, cx, cz] = centre.row;
  const result: CameraReport = {
    cx,
    cz,
    rows: rows.length,
    samples: [],
    initialHeap: heap(),
  };
  const enter = async () => {
    const t = performance.now();
    id('reliefBtn').click();
    while (id('explorer').dataset.state !== 'ready') {
      if (performance.now() - t > 150000) throw Error('Scene unavailable');
      await tick();
    }

    return performance.now() - t;
  };

  let gl: WebGL2RenderingContext | null = null;
  let ext: TimerExtension | null = null;
  if (live) {
    const start = performance.now();
    while (!s.live) {
      if (performance.now() - start > 8000) throw Error('Load a hero in the companion first');
      await tick();
    }

    if (s.live.tier !== tier + 1) throw Error('Pass --tiers with the current hero tier');
    input('follow').checked = false;
  }

  if (extra || live) {
    for (let j = 16; j < (live ? 21 : 19); j++) enabled.add(j);
    if (extra) for (const j of [21, 22, 23]) enabled.add(j);
    id('groups').dispatchEvent(new Event('change'));
    if (live) {
      const start = performance.now();
      while (!Number.isInteger(s.live?.lootRev) || !id('lootStatus').hidden) {
        if (performance.now() - start > 15000) throw Error('Live loot unavailable');
        await tick();
      }
    }
  }

  if (mode === '2d') {
    for (let j = 0; j < 16; j++) enabled.add(j);
    input('autoLoot').checked = input('furniture').checked = true;
  } else {
    result.cold = await enter();
    if (!live) result.start = id('exCoords').textContent;
    id('exExit').click();
    id('reliefClose').click();
    await tick();
    await tick();
    result.warm = await enter();
    const canvas = id('exScene');
    if (!(canvas instanceof HTMLCanvasElement)) throw Error('Missing 3D canvas');
    gl = canvas.getContext('webgl2');
    if (!gl) throw Error('WebGL 2 is unavailable');
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    result.renderer = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    const timer: unknown = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    if (timerExtension(timer)) ext = timer;
    id('exSpeed').click();
  }

  const queries: [WebGLQuery, Sample][] = [];
  const key = (type: string, code: string) => id('explorer').dispatchEvent(new KeyboardEvent(type, { code }));
  const keys = ['KeyW', 'ShiftLeft', 'ArrowRight'];
  for (let run = -1; run < runs; run++) {
    if (gl) {
      id('exFly').click();
      id('exHome').click();
      for (const k of keys) key('keydown', k);
    }

    await tick();
    const samples: Sample[] = [];
    for (let i = 0; i < frames; i++) {
      const b: Sample = gl ? { calls: 0, triangles: 0, uploads: 0 } : {};
      host.bench = b;
      const q = ext && gl && gl.createQuery();
      if (q && gl && ext) gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
      const t = performance.now();
      const f = i / frames;
      if (!gl) {
        s.zoom = f < 0.6 ? 4 + 16 * Math.sin((Math.PI * f) / 0.6) : 12;
        map.focus(cx + Math.sin(f * 6.28) * 16, cz + Math.cos(f * 6.28) * 6);
      } else if (i > 0) {
        if (i === Math.ceil(frames * 0.53)) id('exOrbit').click();
        if (i === Math.ceil(frames * 0.74)) id('exWalk').click();
        if (i === Math.ceil(frames * 0.88)) id('exFly').click();
        for (const k of keys) key('keydown', k);
      }

      await tick();
      if (q && gl && ext) {
        gl.endQuery(ext.TIME_ELAPSED_EXT);
        queries.push([q, b]);
      }

      b.interval = performance.now() - t;
      if (!gl) b.groups = s.bins.length;
      if (!gl && b.dots != null) b.layout = (b.dots || 0) - (b.paintPoints || 0) - (b.visible || 0);
      samples.push(b);
      host.bench = null;
    }

    if (gl) for (const k of keys) key('keyup', k);
    if (run >= 0) result.samples.push(samples);
  }

  if (gl) {
    for (const name of ['exFly', 'exOrbit', 'exHome']) {
      id(name).click();
      await tick();
    }

    for (const [q, b] of queries) {
      if (ext && gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE) && !gl.getParameter(ext.GPU_DISJOINT_EXT))
        b.gpu = Number(gl.getQueryParameter(q, gl.QUERY_RESULT)) / 1e6;
      gl.deleteQuery(q);
    }
  }

  result.longTasks = longTasks;
  result.heap = heap();
  const measured = result.samples.flat();
  result.summary = stats(measured);
  if (gl) {
    const submitted = measured.filter((s) => s.calls !== undefined && s.calls > 0);
    result.submitted = submitted.length;
    result.skipped = measured.length - submitted.length;
    result.submittedSummary = stats(submitted);
    result.elapsed = measured.reduce((sum, r) => {
      if (r.interval === undefined) throw Error('Missing frame interval');
      return sum + r.interval;
    }, 0);
  }

  result.rooms = performance
    .getEntriesByType('resource')
    .filter((e): e is PerformanceResourceTiming => e instanceof PerformanceResourceTiming && e.name.endsWith('.bin'))
    .map((e) => [e.duration, e.transferSize]);

  return result;
}

export type CameraRunner = typeof runBench;
Object.assign(globalThis, { runBench });
