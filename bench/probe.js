const glp = WebGL2RenderingContext.prototype;
for (const name of ['drawElements', 'drawArrays', 'bufferData', 'bufferSubData']) {
  const fn = glp[name];
  glp[name] = function (...args) {
    const b = window.bench;
    if (b) {
      if (name.startsWith('draw')) {
        b.calls++;
        if (args[0] === this.TRIANGLES)
          b.triangles += (name === 'drawElements' ? args[1] : args[2]) / 3;
      } else b.uploads++;
    }

    return fn.apply(this, args);
  };
}

const longTasks = [];
new PerformanceObserver((l) =>
  longTasks.push(...l.getEntries().map((e) => [e.startTime, e.duration])),
).observe({ type: 'longtask' });
const tick = () => new Promise((resolve) => requestAnimationFrame(resolve));
const id = (k) => document.getElementById(k);

function stats(records) {
  const result = {};
  for (const k of new Set(records.flatMap(Object.keys))) {
    const a = records
      .map((r) => r[k])
      .filter(Number.isFinite)
      .sort((x, y) => x - y);
    if (a.length) result[k] = [0.5, 0.95, 0.99].map((p) => +a[Math.ceil(p * a.length) - 1].toFixed(3));
  }

  return result;
}

async function runBench(mode, tier, runs, frames, extra, live) {
  const { atlasState: s, enabled } = await import('./src/ui.js');
  const { poi } = await import('./src/catalog.js');
  const map = await import('./src/map.js');
  const rows = poi[tier].filter((r) => r[0] < 16);
  const density = (p) =>
    rows.reduce((n, r) => n + (Math.abs(r[1] - p[1]) < 30 && Math.abs(r[2] - p[2]) < 24), 0);
  const [, cx, cz] = rows
    .map((row) => [density(row), ...row.slice(1, 3)])
    .sort((a, b) => b[0] - a[0])[0];
  const result = {
    cx,
    cz,
    rows: rows.length,
    samples: [],
    initialHeap: performance.memory?.usedJSHeapSize,
  };
  const enter = async () => {
    let t = performance.now();
    id('reliefBtn').click();
    while (id('explorer').dataset.state !== 'ready') {
      if (performance.now() - t > 150000) throw Error('Scene unavailable');
      await tick();
    }

    return performance.now() - t;
  };

  let gl, ext;
  if (live) {
    const start = performance.now();
    while (!s.live) {
      if (performance.now() - start > 8000) throw Error('Load a hero in the companion first');
      await tick();
    }

    if (s.live.tier !== tier + 1) throw Error('Pass --tiers with the current hero tier');
    id('follow').checked = false;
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
    id('autoLoot').checked = id('furniture').checked = true;
  } else {
    result.cold = await enter();
    if (!live) result.start = id('exCoords').textContent;
    id('exExit').click();
    id('reliefClose').click();
    await tick();
    await tick();
    result.warm = await enter();
    gl = id('exScene').getContext('webgl2');
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    result.renderer = info
      ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL)
      : gl.getParameter(gl.RENDERER);
    ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    id('exSpeed').click();
  }

  const queries = [];
  const key = (type, code) => id('explorer').dispatchEvent(new KeyboardEvent(type, { code }));
  const keys = ['KeyW', 'ShiftLeft', 'ArrowRight'];
  for (let run = -1; run < runs; run++) {
    if (gl) {
      id('exFly').click();
      id('exHome').click();
      for (const k of keys) key('keydown', k);
    }

    await tick();
    const samples = [];
    for (let i = 0; i < frames; i++) {
      const b = (window.bench = gl ? { calls: 0, triangles: 0, uploads: 0 } : {});
      const q = ext && gl.createQuery();
      if (q) gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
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
      if (q) {
        gl.endQuery(ext.TIME_ELAPSED_EXT);
        queries.push([q, b]);
      }

      b.interval = performance.now() - t;
      if (!gl) b.groups = s.bins.length;
      if (!gl && b.dots != null) b.layout = (b.dots || 0) - (b.paintPoints || 0) - (b.visible || 0);
      samples.push(b);
      window.bench = null;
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
      if (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE) && !gl.getParameter(ext.GPU_DISJOINT_EXT))
        b.gpu = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
      gl.deleteQuery(q);
    }
  }

  result.longTasks = longTasks;
  result.heap = performance.memory?.usedJSHeapSize;
  const measured = result.samples.flat();
  result.summary = stats(measured);
  if (gl) {
    const submitted = measured.filter((s) => s.calls > 0);
    result.submitted = submitted.length;
    result.skipped = measured.length - submitted.length;
    result.submittedSummary = stats(submitted);
    result.elapsed = measured.reduce((sum, r) => sum + r.interval, 0);
  }

  result.rooms = performance
    .getEntriesByType('resource')
    .filter((e) => e.name.endsWith('.bin'))
    .map((e) => [e.duration, e.transferSize]);

  return result;
}

globalThis.runBench = runBench;
