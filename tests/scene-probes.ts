import type { View } from '../src/surface.js';
import type { Diagram } from '../src/relief-gpu.js';
import type { Point } from '../src/relief.js';
import type { Marker, Position } from '../src/interactions.js';

// Each probe runs in isolation. Only the page being instrumented carries these fields.
type SceneWindow = Window & {
  reliefOps?: { bufferData: number; drawArrays: number; readPixels: number };
  pairedLabels?: boolean;
  crossedLabel?: boolean;
  reliefID?: () => Point['id'];
  cameraID?: () => Marker['id'] | null;
};

export const inventoryRows = (rows: Element[]) =>
  Object.fromEntries(
    rows.map((row) => {
      const id = row.querySelector('small')?.textContent.match(/#(\d+)/)?.[1];
      if (!id) throw Error('Missing container ID');
      const items = [...row.querySelectorAll('[role=listitem]')].map((el) => [
        el.querySelector('.itemName')?.textContent,
        Number(el.querySelector('strong')?.textContent.split('×')[1] || 1),
      ]);
      return [id, items] as const;
    }),
  );

export const missingQueries = (input: HTMLInputElement, queries: [string, string, string, string[]][]) =>
  queries.filter(([, , term, ids]) => {
    input.value = term;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const rows = document.querySelectorAll('#libRows article[data-group="7"] small:first-of-type');
    const found = new Set(Array.from(rows, (row) => row.textContent.match(/#(\d+)/)?.[1]));
    return !ids.every((id) => found.has(id));
  });

export const inventoryFits = (rows: Element[]) => rows.every((el) => el.scrollWidth <= el.clientWidth + 1);

export const cameraVisible = () => {
  const element = (id: string) => {
    const el = document.getElementById(id);
    if (!el) throw Error('Missing element ' + id);
    return el;
  };
  const rect = (id: string) => element(id).getBoundingClientRect();
  const card = rect('exCard'),
    scene = rect('exScene');
  const x = scene.left + scene.width / 2,
    y = scene.top + scene.height / 2;
  if (card.left < x && card.right > x && card.top < y && card.bottom > y) return false;
  return ['exVisit', 'exLocate', 'exDismiss'].every((id) => {
    const b = rect(id);
    return element(id).contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
  });
};

export const linkVisible = (el: Element) => el.clientHeight >= 36 && el.getBoundingClientRect().right <= innerWidth;

export const visitedStage = async ([tier, u, v]: [number, number, number]) => {
  const { project } = await import('./src/map.js');
  const plan = document.getElementById('map');
  if (!plan) throw Error('Missing map');
  const [x, y] = project(u, v);
  return (
    document.querySelector<HTMLSelectElement>('#tier')?.selectedIndex === tier &&
    Math.abs(x - plan.clientWidth / 2) < 1 &&
    Math.abs(y - plan.clientHeight / 2) < 1
  );
};

export const clearStorage = () => localStorage.clear();

export const compareRelief = async () => {
  const { entry } = await import('./src/entry.js');
  const { data, terrainMask, surveys, interiors, containers, loadBacking, routes } = await import('./src/catalog.js');
  const { schematic, raster } = await import('./src/surface.js');
  const { createReliefGPU } = await import('./src/relief-gpu.js');
  const gpu = createReliefGPU(() => {}, true);
  if (!gpu) throw Error('WebGL 2 unavailable');
  const gl = gpu.canvas.getContext('webgl2');
  if (!gl) throw Error('Missing relief WebGL context');
  let submitted = 0,
    uploaded = 0;
  gl.bufferSubData = new Proxy(gl.bufferSubData.bind(gl), {
    apply(upload, target: WebGL2RenderingContext, args: unknown[]) {
      const [binding, , data, , count] = args;
      if (binding === target.ELEMENT_ARRAY_BUFFER) {
        if (!(data instanceof Uint32Array)) throw Error('Unexpected relief index type');
        uploaded += data.BYTES_PER_ELEMENT * (typeof count === 'number' ? count : data.length);
      }
      Reflect.apply(upload, target, args);
    },
  });

  const indexed = gl.drawElements.bind(gl),
    direct = gl.drawArrays.bind(gl);
  gl.drawElements = (...args) => {
    submitted += args[1] / 3;
    return indexed(...args);
  };
  gl.drawArrays = (...args) => {
    if (gl.isEnabled(gl.DEPTH_TEST)) submitted += args[2] / 3;
    return direct(...args);
  };
  const ctx = () => {
    const c = document.createElement('canvas');
    c.width = 384;
    c.height = 240;
    const context = c.getContext('2d', { willReadFrequently: true });
    if (!context) throw Error('Missing 2D context');
    return context;
  };
  const cpu = ctx(),
    capture = ctx();
  const rows = [];
  for (let i = 0; i < 4; i++) {
    const scene = schematic(
      entry(data, i),
      entry(terrainMask, i),
      entry(surveys, i),
      entry(interiors, i).props,
      entry(containers, i),
      await loadBacking(i),
    );
    for (let mode = 0; mode < 4; mode++) {
      const [ox, oy] = entry(entry(routes, i), 0),
        yaw = 0.46 * mode - 0.72,
        pitch = entry([0.8, Math.PI / 2, 0.49, 0.98], mode);
      const view: View = {
        X: 192,
        Y: 120,
        ox,
        oy,
        scale: entry([11, 4, 15, 18], mode),
        stretch: 1 + 0.5 * mode,
        cos: Math.cos(yaw),
        sin: Math.sin(yaw),
        tilt: Math.sin(pitch),
        rise: Math.cos(pitch),
      };
      if (mode === 2) view.detailScale = 32;
      const options: [number, boolean, boolean] = [mode === 3 ? 0 : 10, mode !== 1, mode !== 3];
      const pixels = () => {
        capture.clearRect(0, 0, 384, 240);
        capture.drawImage(gpu.canvas, 0, 0);
        return capture.getImageData(0, 0, 384, 240).data;
      };
      uploaded = 0;
      gpu.draw(scene, view, ...options);
      const fresh = pixels(),
        initialBytes = uploaded;
      // Shift the camera by ten pixels along the projected horizontal axis.
      // The next frame returns to the reference pose using both retained ranges.
      gpu.draw(
        scene,
        { ...view, ox: ox + (10 * view.cos) / view.scale, oy: oy - (10 * view.sin) / view.scale },
        ...options,
      );
      submitted = uploaded = 0;
      const before = raster(cpu, scene, view, ...options),
        after = gpu.draw(scene, view, ...options);
      const total =
        ((options[2] ? scene.faces.length : scene.propStart) - (options[1] ? 0 : scene.propStart - scene.wallStart)) /
        4;
      const a = cpu.getImageData(0, 0, 384, 240).data,
        b = pixels();
      if (!fresh.every((value, i) => value === b[i])) throw Error('Cached draw changed pixels');
      let covered = 0,
        boundary = 0,
        error = 0,
        samples = 0,
        wrong = 0;
      for (let k = 0; k < a.length; k += 4) {
        if (a[k + 3] || b[k + 3]) covered++;
        if (a[k + 3] !== b[k + 3]) boundary++;
        for (let c = 0; c < 3; c++) error += Math.abs(entry(a, k + c) - entry(b, k + c));
      }
      // Compare stable interiors. GL uses a half-open rule for shared edges.
      for (let y = 12; y < 240; y += 41)
        for (let x = 10; x < 384; x += 47) {
          const hit = before(x, y);
          if (
            !hit ||
            (
              [
                [0, 1],
                [1, 0],
                [0, -1],
                [-1, 0],
              ] as const
            ).some(([dx, dy]) => {
              const neighbour = before(x + dx, y + dy);
              return !neighbour || Math.abs(hit[2] - neighbour[2]) > 0.01;
            })
          )
            continue;
          samples++;
          const other = after(x, y);
          if (!other || hit.some((v, j) => Math.abs(v - entry(other, j)) > 0.002)) wrong++;
        }
      rows.push({
        tier: i + 1,
        mode,
        total,
        submitted,
        initialBytes,
        uploaded,
        covered,
        boundary,
        error: error / (3 * covered),
        samples,
        wrong,
      });
    }
  }
  // The middle eight triangles form a single visible range at a nonzero offset.
  const diagram = new Float32Array([100, 100, 0, 101, 100, 0, 101, 101, 0, -2, -2, 0, 2, -2, 0, 0, 2, 0]);
  const faces = new Uint32Array(24 * 4);
  for (let i = 0; i < 24; i++) faces.set(i >= 8 && i < 16 ? [3, 4, 5, 0] : [0, 1, 2, 0], i * 4);
  submitted = uploaded = 0;
  const single: Diagram = {
    diagram,
    faces,
    sections: [],
    xyz: diagram,
    floorCount: diagram.length,
    wallStart: faces.length,
    propStart: faces.length,
    propVertex: diagram.length,
    frames: new Map(),
  };
  const pick = gpu.draw(
    single,
    { X: 192, Y: 120, ox: 0, oy: 0, scale: 10, stretch: 1, cos: 1, sin: 0, tilt: 1, rise: 0 },
    10,
    true,
    true,
  );
  if (submitted !== 8 || uploaded || !pick(192, 120)) throw Error('Contiguous triangle range did not draw directly');
  // Each original group of eight crosses a 100 m gap. Only the central pair
  // in each group is visible. The final group is incomplete.
  const split = new Uint32Array(21 * 4);
  for (let i = 0; i < 21; i++) split.set(i % 8 === 3 || i % 8 === 4 ? [3, 4, 5, 0] : [0, 1, 2, 0], i * 4);
  const mixed: Diagram = { ...single, diagram: diagram.slice(), faces: split, wallStart: 4 * 4, propStart: 12 * 4 };
  const view = { X: 192, Y: 120, ox: 0, oy: 0, scale: 10, stretch: 1, cos: 1, sin: 0, tilt: 1, rise: 0 };
  for (const [walls, decor, want] of [
    [true, true, 6],
    [false, true, 4],
    [false, false, 1],
    [true, false, 3],
  ] as const) {
    submitted = uploaded = 0;
    const sample = gpu.draw(mixed, view, 10, walls, decor);
    if (submitted !== want || !sample(192, 120))
      throw Error('Separated surfaces: expected ' + want + ' triangles, drew ' + submitted);
  }
  gpu.release();
  return rows;
};

export const instrumentGPU = () => {
  const gl = document.querySelector<HTMLCanvasElement>('#reliefGround')?.getContext('webgl2');
  if (!gl) throw Error('Missing relief WebGL context');
  const state: SceneWindow = window;
  const ops = (state.reliefOps = { bufferData: 0, drawArrays: 0, readPixels: 0 });
  for (const name of ['bufferData', 'drawArrays', 'readPixels'] as const) {
    Object.defineProperty(gl, name, {
      configurable: true,
      value: new Proxy(gl[name], {
        apply(original, context: WebGL2RenderingContext, args: unknown[]) {
          ops[name]++;
          Reflect.apply(original, context, args);
        },
      }),
    });
  }
};

export const zoomLimits = async (canvas: HTMLCanvasElement) => {
  const { reliefOps: ops }: SceneWindow = window;
  if (!ops) throw Error('Missing WebGL counters');
  const frame = () => new Promise(requestAnimationFrame);
  const settle = async () => {
    await new Promise((r) => setTimeout(r, 300));
    await frame();
    await frame();
  };
  const wheel = (deltaY: number) => canvas.dispatchEvent(new WheelEvent('wheel', { deltaY, cancelable: true }));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw Error('Missing overlay context');
  const clear = ctx.clearRect.bind(ctx);
  let paints = 0;
  ctx.clearRect = (...args) => {
    paints++;
    clear(...args);
  };
  try {
    for (const sign of [1, -1]) {
      // Travel from one extreme to the other, then continue scrolling past it.
      const draws = ops.drawArrays;
      wheel(sign * 5000);
      await settle();
      if (ops.drawArrays === draws) throw Error('Zoom did not move away from previous limit');
      paints = 0;
      for (let i = 0; i < 8; i++) {
        wheel(sign * 20);
        await frame();
      }
      await settle();
      if (paints !== 0) throw Error('Extra paints at zoom limit: ' + paints);
    }
  } finally {
    Reflect.deleteProperty(ctx, 'clearRect');
  }
};

export const dragPick = async (canvas: HTMLCanvasElement) => {
  const { reliefOps: ops }: SceneWindow = window;
  if (!ops) throw Error('Missing WebGL counters');
  const terrain = document.querySelector<HTMLCanvasElement>('#reliefGround');
  const gl = terrain?.getContext('webgl2');
  if (!terrain || !gl) throw Error('Missing WebGL terrain');
  const frame = () => new Promise(requestAnimationFrame);
  const pointer = (
    type: 'pointerdown' | 'pointerup' | 'pointermove' | 'pointercancel',
    offsetX: number,
    offsetY: number,
    shiftKey = true,
  ) => {
    const handler = canvas[`on${type}`];
    if (!handler) throw Error('Missing handler ' + type);
    const event = new PointerEvent(type, { pointerId: 1, button: 0, buttons: 1, shiftKey });
    Object.defineProperties(event, { offsetX: { value: offsetX }, offsetY: { value: offsetY } });
    handler.call(canvas, event);
  };
  const original = gl.uniform2i.bind(gl);
  let sample: [number, number] | undefined;
  gl.uniform2i = (location, x, y) => {
    sample = [x, y];
    original(location, x, y);
  };
  try {
    pointer('pointerdown', 120, 240);
    const move = async (x: number, y: number) => {
      pointer('pointermove', 120 + x, 240 + y);
      await frame();
    };
    await move(10, 10);
    const before = ops.drawArrays;
    await move(23, 18);
    if (ops.drawArrays !== before) throw Error('Redrew terrain inside the pan margin');
    await move(140, 40);
    if (ops.drawArrays === before) throw Error('Did not refill the pan margin');
    await move(27, 12);
    await move(18, 6);
    pointer('pointerup', 138, 246);
    const r = canvas.getBoundingClientRect(),
      g = terrain.getBoundingClientRect();
    const x = r.width / 2 + 36 + 18,
      y = r.height / 2 + 6;
    const wantX = Math.floor(((r.left + x - g.left) * terrain.width) / g.width);
    const wantY = terrain.height - 1 - Math.floor(((r.top + y - g.top) * terrain.height) / g.height);
    pointer('pointerdown', x, y);
    pointer('pointerup', x, y);
    if (!sample || sample[0] !== wantX || sample[1] !== wantY)
      throw Error('Wrong terrain pick ' + JSON.stringify({ sample, wantX, wantY }));
    await new Promise((r) => setTimeout(r, 400));
    await frame();
    if (terrain.style.transform) throw Error('Translated terrain after settling');
    pointer('pointerdown', 120, 240);
    pointer('pointermove', 130, 240, false);
    await frame();
    const w = terrain.width;
    await move(23, 18);
    if (terrain.width !== w) throw Error('Reallocated terrain while switching from rotation to pan');
    pointer('pointercancel', 143, 258);
    await new Promise((r) => setTimeout(r, 400));
    await frame();
  } finally {
    Reflect.deleteProperty(gl, 'uniform2i');
  }
};

export const readOps = () => {
  const { reliefOps }: SceneWindow = window;
  if (!reliefOps) throw Error('Missing WebGL counters');
  return reliefOps;
};

export const sendPosition = async () => {
  window.dispatchEvent(new Event('atlas-position'));
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
};

export const loseContext = () => {
  const loss = document
    .querySelector<HTMLCanvasElement>('#reliefGround')
    ?.getContext('webgl2')
    ?.getExtension('WEBGL_lose_context');
  if (!loss) throw Error('No WebGL context loss extension');
  loss.loseContext();
};

export const delayWorker = async () => {
  if (typeof document === 'undefined') await new Promise((resolve) => setTimeout(resolve, 500));
};

export const roomWorker = async () => {
  const { createRoomLoader } = await import('./src/room-worker.js');
  const stop = new AbortController();
  const loader = createRoomLoader(1, stop.signal);
  const tick = (ms: number) => new Promise((resolve) => setTimeout(() => resolve('timeout'), ms));
  try {
    const pending = loader.decode(new ArrayBuffer(0)).then(
      () => 'accepted',
      (e: unknown) => (e instanceof Error ? e.message : String(e)),
    );
    const answer = await Promise.race([pending, tick(7000)]);
    if (answer !== 'Invalid room') throw Error('First request: ' + answer);
    const next = await loader.section([], 0);
    if (next.length !== 1 || next[0]?.indices.length !== 0) throw Error('Unexpected section');
  } finally {
    stop.abort();
  }
  const cancel = new AbortController();
  const second = createRoomLoader(1, cancel.signal);
  const job = second.section([], 0).then(
    () => false,
    () => true,
  );
  cancel.abort();
  if ((await Promise.race([job, tick(1000)])) !== true) throw Error('Lost cancellation');
};

export const tileProbe = async () => {
  const { installArt } = await import('./src/art.js');
  const { dungeon } = await import('./src/dungeon.js');
  installArt({ models: true, world: true, sprites: [], keys: {} });
  const requests: string[] = [],
    cancelled: string[] = [],
    states: string[] = [];
  const tiles = [0, 16, 32, 192, 288].map((x, i) => [String(i).repeat(64), x, 0, 1, 16, 0]);
  const fetch = window.fetch;
  window.fetch = (url, options) => {
    if (!(url instanceof URL)) return fetch(url, options);
    if (url.pathname.endsWith('/world/index.json'))
      return Promise.resolve(Response.json({ version: 1, tiers: [tiles], surfaces: {} }));
    if (!url.pathname.includes('/world/')) return fetch(url, options);
    const key = url.pathname.split('/').pop()?.[0];
    if (!key) throw Error('Missing tile key');
    requests.push(key);
    if (key === '3') {
      // A valid tier I tile with no meshes, decoded by the actual worker.
      const header = new Uint8Array([65, 84, 87, 49, 1, 0, 0, 0]);
      const body = new Response(header).body;
      if (!body) throw Error('Missing tile body');
      return Promise.resolve(new Response(body.pipeThrough(new CompressionStream('gzip'))));
    }
    if (key === '4') return Promise.resolve(new Response(null, { status: 404 }));
    const signal = options?.signal;
    if (!signal) throw Error('Missing cancellation signal');
    return new Promise<Response>((_, reject) =>
      signal.addEventListener(
        'abort',
        () => {
          cancelled.push(key);
          reject(signal.reason);
        },
        { once: true },
      ),
    );
  };
  const canvas = document.querySelector('canvas');
  if (!canvas) throw Error('Missing room canvas');
  const scene = dungeon(
    canvas,
    1,
    { xyz: [], faces: [], floorCount: 0, wallStart: 0, propStart: 0 },
    () => {},
    (s) => states.push(s),
    () => 0,
    [],
    null,
  );
  const draw = async (x: number) => {
    scene.draw([x, 1, 8], 0, 0, 70, false, false, false);
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  try {
    await scene.start();
    await draw(8);
    await draw(14);
    if (requests.join() !== '0,1,2' || cancelled.length) throw Error('Nearby requests changed');
    await draw(200);
    if (requests.join() !== '0,1,2,3') throw Error('Destination blocked by stale downloads: ' + requests);
    const deadline = performance.now() + 7000;
    while (states.at(-1) === 'loading' && performance.now() < deadline) {
      await new Promise(requestAnimationFrame);
      await draw(200);
    }
    if (states.at(-1) !== 'ready' || states.includes('missing')) throw Error('Destination failed: ' + states);
    await draw(288);
    if (states.at(-1) !== 'missing') throw Error('Missing tile was not reported');
    await draw(8);
    if (requests.join() !== '0,1,2,3,4,0,1,2') throw Error('Revisit blocked: ' + requests);
    if (states.at(-1) !== 'loading') throw Error('Stale status: ' + states);
  } finally {
    scene.dispose();
    window.fetch = fetch;
  }
  if (cancelled.join() !== '0,1,2,0,1,2') throw Error('Unreleased downloads: ' + cancelled);
};

export const offlineReady = () => navigator.serviceWorker.ready;

export const topView = () => document.querySelector('#pitch3')?.textContent === '90°';

export const tapPair = (canvas: HTMLCanvasElement) => {
  const tap = (dx: number, dy: number) => {
    const { left, top, width, height } = canvas.getBoundingClientRect();
    const init = {
      clientX: left + width / 2 + dx,
      clientY: top + height / 2 + dy,
      pointerId: 1,
      pointerType: 'mouse',
      bubbles: true,
    };
    for (const type of ['pointerdown', 'pointerup']) canvas.dispatchEvent(new PointerEvent(type, init));
    return [height, document.querySelector('#read3')?.textContent];
  };
  return [tap(0, 100), tap(0, 0)];
};

export const heroAtGoal = (goal: Position) => ({
  x: goal.x,
  y: goal.y + 1.1 - 0.48,
  z: goal.z,
  title: 'Hero',
  hero: true,
  color: '#86ffcf',
  text: '●',
});

export const traceLabels = () => {
  const state: SceneWindow = window;
  const ctx = document.querySelector<HTMLCanvasElement>('#exLabels')?.getContext('2d');
  if (!ctx) throw Error('Missing label overlay');
  const glyphs: [string, number, number][] = [];
  let end: [number, number] | undefined;
  const clear = ctx.clearRect.bind(ctx),
    line = ctx.lineTo.bind(ctx),
    draw = ctx.fillText.bind(ctx),
    stroke = ctx.stroke.bind(ctx);
  ctx.clearRect = (...args) => {
    glyphs.length = 0;
    state.crossedLabel = false;
    state.pairedLabels = false;
    clear(...args);
  };
  ctx.lineTo = (...args) => {
    end = args;
    line(...args);
  };
  ctx.stroke = (path?: Path2D) => {
    const to = end;
    if (Math.abs(ctx.lineWidth - 1.4) < 0.001 && to && glyphs.some(([, x, y]) => Math.hypot(x - to[0], y - to[1]) < 10))
      state.crossedLabel = true;
    if (path) stroke(path);
    else stroke();
  };
  ctx.fillText = (...args) => {
    const [text, x, y] = args;
    glyphs.push([text, x, y]);
    if (glyphs.some((a) => a[0] === '●') && glyphs.some((a) => String(a[0]) === '1')) state.pairedLabels = true;
    draw(...args);
  };
};

export const hasPair = () => {
  const state: SceneWindow = window;
  return state.pairedLabels;
};

export const hasCrossing = () => {
  const state: SceneWindow = window;
  return state.crossedLabel;
};

// selected_views.py injects these probes next to showModal in the compiled
// modules. Resolve their local bindings on every read, after the user switches views.
declare const selection: Point | null | undefined;

export const observeRelief = () => {
  const state: SceneWindow = window;
  state.reliefID = () => selection?.id;
};

declare const card: HTMLElement;
declare const selected: Marker | null | undefined;
declare const focusPoint: Marker | null;
declare const origin: Marker;
declare const start: Point | null;

export const observeCamera = () => {
  const state: SceneWindow = window;
  state.cameraID = () => (!card.hidden && selected ? selected.id : focusPoint === origin ? start?.id : null);
};

export const pendingDungeon = () => new Promise<void>(() => {});

export const selectionState = async (stage: string) => {
  const { atlasState: s } = await import('./src/ui.js');
  const el = document.activeElement;
  if (!el) throw Error('Missing keyboard focus');
  const state: SceneWindow = window;
  const target = stage === 'relief' ? state.reliefID?.() : stage === 'camera' ? state.cameraID?.() : s.inspected?.[9];
  return [s.tier, target, s.step, el.id || el.tagName];
};

export const checkBar = (root: Element, canvas: string) => {
  const target = root.querySelector(canvas);
  if (!target) throw Error('Missing canvas ' + canvas);
  const { top, height } = target.getBoundingClientRect();
  if (innerWidth >= 460 && innerHeight <= 390 && height < 145) return ['canvas too short'];
  const title = root.querySelector<HTMLElement>('#reliefTitle');
  if (root.id === 'relief' && (!title?.clientWidth || title.scrollWidth > title.clientWidth + 1))
    return ['tier hidden or clipped'];
  const list = root.querySelectorAll<HTMLElement>(
    '.mapTools button,.mapTools select,.sceneTop button,#reliefTitle,#pairBar select,#pairBar button,.cameraBar button',
  );
  return [...list]
    .filter((el) => {
      const r = el.getBoundingClientRect();
      if (!r.width) return false;
      const overlaps = r.bottom > top + 0.5 && (!el.closest('#pairBar') || r.top < top + height);
      return (
        r.left < 0 ||
        r.right > innerWidth + 0.5 ||
        overlaps ||
        (el.closest('.cameraBar') && el.scrollWidth > el.clientWidth + 1) ||
        !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
      );
    })
    .map((el) => el.id || el.innerText);
};

export const reopenCamera = async () => {
  const dialog = document.getElementById('explorer');
  const exit = document.getElementById('exExit');
  const launch = document.getElementById('explore3');
  if (!(dialog instanceof HTMLDialogElement) || !exit || !launch) throw Error('Missing camera controls');
  const closed = new Promise((resolve) => dialog.addEventListener('close', resolve, { once: true }));
  exit.click();
  launch.click();
  await closed;
  await new Promise((resolve) => setTimeout(resolve, 0));
  if (!dialog.open) throw Error('Failed to reopen the camera');
  exit.click();
  if (dialog.open) throw Error('Reopened camera lost its controls');
};

// With all markers hidden the only non-transparent pixels on this canvas
// should come from the selected destination, not a marker or its leader.
export function onlySelectionRing(visible: boolean) {
  const canvas = document.querySelector<HTMLCanvasElement>('#exLabels');
  const ctx = canvas?.getContext('2d');
  if (!canvas || !ctx || !canvas.width || !canvas.height) return false;
  const { width, height } = canvas;
  const pixels = ctx.getImageData(0, 0, width, height).data;
  let left = width,
    right = 0,
    top = height,
    bottom = 0,
    bright = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (!pixels[i + 3]) continue;
    const x = (i / 4) % width,
      y = Math.floor(i / 4 / width);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
    if (pixels[i]! > 185 && pixels[i + 1]! > 160) bright++;
  }
  const w = right - left + 1,
    h = bottom - top + 1;
  if (!visible) return left === width;
  return bright > 60 && w >= 33 && h >= 33 && w <= 41 && h <= 41;
}
