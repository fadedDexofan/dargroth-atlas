import type { dungeon } from '#atlas/dungeon';
import type { Row } from '#atlas/map-layers';
import type { Bin } from '#atlas/interiors';

type World = ReturnType<typeof dungeon>;
type Flight = [angle: number, heading: number, height?: number, free?: boolean, x?: number, z?: number];
type FlightHits = ReturnType<World['pick']>[];
type Vec = [number, number, number];
type Pin = { title: string; row?: Row; group?: number; note?: boolean };
type Orbit = { mode: string; zoom: number; yaw: number };
declare const window: Window & {
  marks: Record<string, [number, number]>;
  diagnostics: number;
  nextPaint: number;
  probe: Pick<World, 'clear'> & {
    eye: () => Vec;
    draw: (...args: Parameters<World['draw']>) => void;
    canvas: HTMLCanvasElement;
    section: () => { cut: number; visible: boolean | undefined; cap: number | undefined };
  };
  staleCap?: boolean;
  orbitProbe: Orbit;
  positionFly: (args: Flight) => Promise<number[]>;
  inspectFlight: (points: Vec[]) => ReturnType<World['inspect']>[];
  flightState: (watch?: boolean) => {
    foot: Vec;
    focus: number[] | null;
    hits: FlightHits;
    delivered: FlightHits | undefined;
  };
  readPins: () => {
    pins: {
      x: number;
      y: number;
      items: { name: string; id: Row[9] | undefined; group: number | undefined; note: boolean }[];
    }[];
  };
  drawnRows: [number, Row[9]][] | null;
};

// Only these hooks run inside intercepted modules. The module's own lexical
// scope supplies the bindings below, with no changes to the deployed site.
declare const u: { cut: { value: number } },
  cut: number,
  canvas: HTMLCanvasElement,
  camera: { position: { toArray: () => Vec } },
  lid: { visible: boolean } | null | undefined,
  draw: World['draw'],
  clear: World['clear'],
  lastCut: number | undefined;
declare let lastView: string | undefined;
declare let foot: Vec, pitch: number, yaw: number, focusPoint: { x: number; y: number; z: number } | null;
declare const world: World;
declare const schedule: () => void;
declare const mode: string, zoom: number, targets: { u: number; v: number; a: Pin; items?: Pin[] }[], bins: Bin<Row>[];

export function recordCut() {
  if (u.cut.value !== cut) window.staleCap = true;
}
export function exposeLamp() {
  window.probe = {
    eye: () => camera.position.toArray(),
    draw: (...args) => {
      if (lastView !== undefined) lastView = undefined;
      draw(...args);
    },
    clear,
    canvas,
    section: () => ({ cut: u.cut.value, visible: lid?.visible, cap: lastCut }),
  };
}
export function exposePins() {
  window.readPins = () => ({
    pins: targets.map((t) => ({
      x: t.u,
      y: t.v,
      items: (t.items || [t.a]).map((o) => ({
        name: o.title,
        id: o.row?.[9],
        group: o.group,
        note: !!o.note,
      })),
    })),
  });
}
export function recordRows() {
  window.drawnRows = bins.flatMap((b) => b.rows.map((row): [number, Row[9]] => [row[0], row[9]]));
}
export function recordOrbit() {
  window.orbitProbe = { mode, zoom, yaw };
}

export const cameraTiming = async () => {
  // Queue a redraw as a room upload would. A pending native frame
  // must run before the test advances its own clock, or schedule()
  // will coalesce the first key press into a callback we never step.
  const element = (id: string) => {
    const el = document.getElementById(id);
    if (!el) throw Error('Missing control ' + id);
    return el;
  };
  const output = element('exCoords');
  if (!(output instanceof HTMLOutputElement)) throw Error('Missing coordinates');
  const nativeFrame = window.requestAnimationFrame.bind(window);
  element('exLabels').dispatchEvent(new Event('atlas-stats'));
  let queue: FrameRequestCallback[] = [],
    id = 0;
  window.requestAnimationFrame = (fn) => {
    queue.push(fn);
    return ++id;
  };
  await new Promise<number>(nativeFrame);
  let now = performance.now() + 1000;
  const coords = () => output.value;
  const altitude = () => Number(coords().split('Y ')[1]);
  const press = (type: string, code: string, repeat = false) => {
    if (!document.activeElement) throw Error('Missing active control');
    return document.activeElement.dispatchEvent(
      new KeyboardEvent(type, { bubbles: true, code, repeat, cancelable: true }),
    );
  };
  const click = (selector: string) => element(selector).click();
  const step = (ms: number) => {
    now += ms;
    const batch = queue;
    queue = [];
    for (const fn of batch) fn(now);
  };
  performance.now = () => now;
  element('exScene').focus();
  const y = altitude();
  press('keydown', 'KeyE');
  step(16);
  const first = altitude() - y;
  press('keydown', 'KeyE', true);
  step(48);
  const held = altitude() - y;
  press('keyup', 'KeyE');
  step(16);
  const tapStart = altitude();
  press('keydown', 'KeyE');
  now += 24;
  press('keyup', 'KeyE');
  step(16);
  const tap = altitude() - tapStart;
  click('exOptions');
  element('cameraHelp').focus();
  press('keydown', 'KeyW');
  step(32);
  click('cameraHelp');
  const help = element('helpDialog');
  if (!(help instanceof HTMLDialogElement && help.open)) throw Error('Help did not open');
  const before = coords();
  step(64);
  const during = coords();
  press('keyup', 'KeyW');
  click('closeHelp');
  step(64);
  const after = coords();
  click('exHide');
  click('exWalk');
  if (element('exWalk').getAttribute('aria-pressed') !== 'true') throw Error('Walk mode did not start');
  step(16);
  step(16);
  press('keydown', 'KeyE');
  step(16);
  step(16);
  const loops = queue.some((fn) => fn.name === 'frame');
  return { first, held, tap, before, during, after, loops };
};

export const markCustomPoints = async () => {
  const { atlasState: s } = await import('./src/ui.js');
  const { routes } = await import('./src/catalog.js');
  const first = routes[0]?.[0];
  if (!first) throw Error('Missing first step');
  const [x, z] = first;
  s.notes = [[0, x + 2, z, 'Test marker']];
  s.live = {
    live: true,
    id: 77,
    tier: 1,
    point: [x - 2, z],
    y: 0,
    frame: 1,
    x: x - 2,
    z,
    dx: 0,
    dz: 1,
    hp: 1,
    maxHp: 1,
    sp: 1,
    maxSp: 1,
    kills: 0,
    secrets: 0,
    total: 0,
    locks: 0,
    artifacts: 0,
    events: [],
  };
  window.marks = {};
  const ctx = document.querySelector<HTMLCanvasElement>('#terrain')?.getContext('2d');
  if (!ctx) throw Error('Missing terrain context');
  const draw = ctx.fillText.bind(ctx);
  ctx.fillText = (key, x, y, ...rest) => {
    if (key === '✦' || key === '●') window.marks[key] = [x, y];
    return draw(key, x, y, ...rest);
  };
};

export const haveMarks = () => window.marks['✦'] && window.marks['●'];

export const readMark = (k: string) => window.marks[k];

export const clearMarks = async () => {
  const { atlasState: s } = await import('./src/ui.js');
  s.live = null;
  s.notes = [];
  window.dispatchEvent(new Event('atlas-position'));
};

export const blockWebGL = () => {
  const original = Reflect.get(HTMLCanvasElement.prototype, 'getContext');
  HTMLCanvasElement.prototype.getContext = new Proxy(original, {
    apply(target, self: HTMLCanvasElement, args: Parameters<HTMLCanvasElement['getContext']>) {
      if (args[0] === 'webgl2') throw Error('Unexpected WebGL context');
      return Reflect.apply(target, self, args);
    },
  });
};

export const pairFits = () =>
  ['pairBar', 'relief'].every((id) => {
    const el = document.getElementById(id);
    if (!el) throw Error(id);
    return el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1;
  });

export const hasBothLabels = () => {
  const t = document.getElementById('terrain');
  if (!(t instanceof HTMLCanvasElement) || t.width < 320 || t.height < 100) return false;
  const ctx = t.getContext('2d');
  if (!ctx) throw Error('Missing labels');
  const p = ctx.getImageData(0, 0, t.width, t.height).data;
  let a = 0,
    b = 0;
  for (let i = 0; i < p.length; i += 4) {
    if (p[i] === 255 && p[i + 1] === 212 && p[i + 2] === 136) a++;
    if (p[i] === 124 && p[i + 1] === 231 && p[i + 2] === 207) b++;
  }
  return a > 150 && b > 150;
};

export const readCoords = async (output: HTMLOutputElement) => {
  await new Promise<number>(requestAnimationFrame);
  return output.value.slice(output.value.indexOf('X '));
};

export const workerReady = () => navigator.serviceWorker.ready;

export function disablePointerLock() {
  Reflect.deleteProperty(Element.prototype, 'requestPointerLock');
}

export const locked = () =>
  document.pointerLockElement === document.querySelector('#exScene') &&
  document.querySelector('#explorer')?.classList.contains('locked');

export const moveLocked = async (canvas: HTMLCanvasElement) => {
  // Let pointer lock settle, then read the heading and send the
  // turn in the same task so another frame cannot intervene.
  await new Promise<number>(requestAnimationFrame);
  const coords = document.getElementById('exCoords');
  if (!coords) throw Error('Missing coordinates');
  const heading = coords.innerText;
  let dx: number | undefined;
  canvas.addEventListener(
    'mousemove',
    (event) => {
      if (document.pointerLockElement === canvas) dx = event.movementX;
    },
    { once: true },
  );
  canvas.dispatchEvent(
    new MouseEvent('mousemove', {
      bubbles: true,
      movementX: 600,
      movementY: 0,
    }),
  );
  await new Promise<number>(requestAnimationFrame);
  return [heading, dx];
};

export const unlocked = () => !document.pointerLockElement && !document.querySelector('#explorer.locked');

export const zoomOut = (canvas: HTMLCanvasElement) => {
  for (let i = 0; i < 15; i++) canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 520 }));
};

export const labelCenter = () => {
  const c = document.querySelector<HTMLCanvasElement>('#exLabels');
  const g = c?.getContext('2d');
  if (!c || !g) throw Error('Missing label context');
  const x = Math.round(c.width / 2),
    y = Math.round(c.height / 2);
  const line = g.getImageData(x, 0, 1, y).data;
  for (let j = y - 1; j > 0; j--) {
    const alpha = line[4 * j + 3];
    if (alpha === undefined) throw Error('Missing label alpha');
    if (alpha > 0) return (j * c.clientHeight) / c.height - 18;
  }
};

export const cameraButtons = () => {
  const scene = document.getElementById('exScene');
  if (!scene) throw Error('Missing scene');
  const top = scene.getBoundingClientRect().top;
  const buttons = [...document.querySelectorAll('.cameraBar button')].filter((b) => b.clientWidth);
  return (
    buttons.length >= 9 &&
    buttons.every((b) => {
      const r = b.getBoundingClientRect();
      return (
        r.left >= 0 &&
        r.right <= innerWidth + 0.1 &&
        r.bottom <= top + 0.1 &&
        b.scrollWidth <= b.clientWidth + 1 &&
        b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
      );
    })
  );
};

export const headingChanged = (old: string) => {
  const el = document.getElementById('exCoords');
  if (!(el instanceof HTMLOutputElement)) throw Error('Missing coordinates');
  return el.value.split(' X')[0] !== old;
};

export const watchFrames = () => {
  window.diagnostics = 0;
  document.addEventListener('atlas-stats', () => window.diagnostics++, { capture: true });
};

export const resetDiagnostics = () => {
  window.diagnostics = 0;
};

export const diagnostics = () => window.diagnostics;

export const animatePlan = async () => {
  const { draw } = await import('./src/map.js');
  const { atlasState } = await import('./src/ui.js');
  const move = () => {
    atlasState.offsetX += 1;
    draw();
    window.nextPaint = requestAnimationFrame(move);
  };
  move();
};

export const stopPlan = () => {
  cancelAnimationFrame(window.nextPaint);
};

// The Russian label is wide enough to conceal a collapsed touch target.
export function shortFlyTarget(button: HTMLButtonElement) {
  const label = button.textContent;
  button.textContent = 'Fly';
  const { width, height } = button.getBoundingClientRect();
  button.textContent = label;

  return width >= height && height >= 34;
}

export const insideParent = (el: HTMLElement) => {
  if (!el.parentElement) throw Error('Missing parent');
  const b = el.getBoundingClientRect(),
    c = el.parentElement.getBoundingClientRect();
  return (
    b.top >= c.top &&
    b.left >= c.left &&
    b.right <= c.right &&
    b.bottom < c.bottom &&
    getComputedStyle(el).pointerEvents === 'none'
  );
};

export const wallEdge = () => {
  const canvas = document.querySelector<HTMLCanvasElement>('#exLabels');
  const g = canvas?.getContext('2d');
  if (!canvas || !g) throw Error('Missing label context');
  const rect = canvas.getBoundingClientRect();
  const { width, height } = canvas;
  const pixels = g.getImageData(0, 0, width, height).data;
  for (let x = width / 2 - 36; x < width / 2 + 36; x++) {
    for (let y = Math.floor(height / 2 - 120); y < height / 2 - 38; y++) {
      const k = (y * width + Math.floor(x)) * 4;
      const alpha = pixels[k + 3];
      if (pixels[k] === 207 && pixels[k + 1] === 154 && pixels[k + 2] === 255 && alpha !== undefined && alpha > 240) {
        return [rect.left + x, rect.top + y + 6];
      }
    }
  }
  return null;
};

export const lampTest = async () => {
  const { draw, clear, canvas } = window.probe;
  const ctx = canvas.getContext('webgl2');
  if (!ctx) throw Error('Missing WebGL 2');
  const gl = ctx;
  const eye: [number, number, number] = [109.3653091157451, 9.328127673849126, 243.6028707601955];
  // Warm up and time the actual marker visibility query. No GPU readbacks here.
  const rays = [];
  for (let run = 0; run < 8; run++) {
    const start = performance.now();
    for (let i = 0; i < 10; i++) clear(eye, { x: 105 + i * 3, y: 0, z: 244 + i });
    if (run) rays.push(performance.now() - start);
  }
  let triangles = 0;
  const drawElements = gl.drawElements.bind(gl),
    drawArrays = gl.drawArrays.bind(gl);
  gl.drawElements = (...args) => {
    if (args[0] === gl.TRIANGLES) triangles += args[1] / 3;
    return drawElements(...args);
  };
  gl.drawArrays = (...args) => {
    if (args[0] === gl.TRIANGLES) triangles += args[2] / 3;
    return drawArrays(...args);
  };
  function capture(turn: number, torch: boolean, moving: boolean) {
    draw(eye, 0.32 + turn, -0.88, 2.9500000059604643, torch, false, moving, true);
    const pixels = new Uint8Array(canvas.width * canvas.height * 4);
    gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    if (gl.getError() !== gl.NO_ERROR) throw Error('Readback failed');
    return pixels;
  }
  function delta(p: Uint8Array, q: Uint8Array) {
    if (p.length !== q.length) throw Error('Use the same drawing resolution');
    let sum = 0;
    for (let i = 0; i < p.length; i++) {
      const a = p[i],
        b = q[i];
      if (a === undefined || b === undefined) throw Error('Missing channel');
      sum += Math.abs(a - b);
    }
    return sum / (p.length * 0.75);
  }
  const results = [];
  let previous = capture(0, true, false);
  for (const angle of [Math.PI, 2 * Math.PI, -Math.PI / 2, Math.PI / 2]) {
    await new Promise<number>(requestAnimationFrame);
    triangles = 0;
    const first = capture(angle, true, true);
    const submitted = triangles;
    const still = capture(angle, true, false);
    const dark = capture(angle, false, false);
    results.push({ submitted, turn: delta(previous, first), drift: delta(first, still), effect: delta(still, dark) });
    previous = still;
  }
  // Submit both cuts before the worker has a chance to answer either one.
  const height = document.querySelector('#exHeight');
  const slice = document.querySelector('#exSlice');
  if (!(height instanceof HTMLInputElement && slice instanceof HTMLSelectElement))
    throw Error('Missing section controls');
  slice.value = 'manual';
  slice.dispatchEvent(new Event('change'));
  for (const cut of [1.25, 2.5]) {
    height.value = String(cut);
    height.dispatchEvent(new Event('input'));
    draw(eye, 0.32, -0.88, cut, true, false, true, true);
    const state = window.probe.section();
    if (state.cut !== cut || (state.visible && state.cap !== cut))
      throw Error('Stale section: ' + JSON.stringify(state));
  }
  return { rays, results };
};

export const lidReady = () => {
  const state = window.probe.section();
  return state.visible && state.cut === 2.5 && state.cap === state.cut;
};

export const uncutScene = () => {
  const state = window.probe.section();
  return state.cut >= 45 && !state.visible;
};

export const staleCap = () => window.staleCap;

export const layerNumbers = (els: HTMLElement[]) => els.map((e) => Number(e.dataset.layer));

export const indeterminate = (e: HTMLInputElement) => e.indeterminate;

export const lootVisibility = async () => {
  const { visible } = await import('./src/markers.js');
  return [0, 14].map((scale) => {
    const groups = new Set(visible(scale).map((row) => row[0]));
    return [7, 15].filter((id) => groups.has(id));
  });
};

export const hasChests = async () => (await import('./src/markers.js')).visible(14).some((r) => r[0] === 7);

export const enableLayers = async () => {
  const { atlasState: s } = await import('./src/ui.js'),
    { poi, routes } = await import('./src/catalog.js');
  for (const el of document.querySelectorAll<HTMLInputElement>('#groups input:not(:checked)')) el.click();
  const first = routes[0]?.[0],
    rows = poi[0];
  if (!first || !rows) throw Error('Missing tier I');
  s.notes = [[0, first[0], first[1], 'Private test marker']];
  return rows.map((r) => [r[0], r[9]]);
};

export const catalogRows = async (tier: number) => {
  window.drawnRows = null;
  const rows = (await import('./src/catalog.js')).poi[tier];
  if (!rows) throw Error('Invalid tier');
  return rows.map((r) => [r[0], r[9]]);
};

export const hasDrawnRows = () => !!window.drawnRows;

export const drawnRows = () => window.drawnRows;

export const pinsReady = () => typeof window.readPins === 'function' && window.readPins().pins.length > 22;

export const readPins = () => window.readPins().pins;

export const fontsReady = () => document.fonts.ready;

export async function ringOffset() {
  const { spotlight } = await import('./src/markers.js');
  const { atlasState: state } = await import('./src/ui.js');
  const point = spotlight();
  return point ? Math.hypot(point[0] - state.width / 2, point[1] - state.height / 2) : null;
}

export async function planView() {
  const { atlasState: s } = await import('./src/ui.js');
  const { world } = await import('./src/map.js');
  const center = world(s.width / 2, s.height / 2).map((value) => Math.round(value * 1000));
  return { angle: s.angle, fit: s.fitMode, zoom: s.zoom, center };
}

export const planMarkers = async () => {
  const { paint, focus, fit, zoom } = await import('./src/map.js');
  const { atlasState: s, c } = await import('./src/ui.js');
  const { routes } = await import('./src/catalog.js');
  const map = c.getBoundingClientRect();
  const scale = document.querySelector('#scale');
  if (!scale) throw Error('Missing scale');
  const errors: (string | string[])[] = [];
  const overlap = (x: number, y: number, r: number, control: Element) => {
    const b = control.getBoundingClientRect();
    return (
      b.width && b.height && Math.hypot(Math.max(b.left - x, 0, x - b.right), Math.max(b.top - y, 0, y - b.bottom)) < r
    );
  };
  fit(true);
  zoom(12 / s.zoom);
  paint(false);
  const b = scale.getBoundingClientRect();
  // Short landscape layouts hide the ruler.
  const left = b.width ? (b.left + b.right) / 2 - map.left : 42;
  const top = b.height ? (b.top + b.bottom) / 2 - map.top : map.height - 34;
  const point = routes[s.tier]?.[s.step];
  if (!point) throw Error('Missing current point');
  focus(point[0], point[1], left, top);
  paint(false);
  // PNG export uses the same plan positions without the on-screen ruler or
  // hint. A shifted badge must retain every row in its original group.
  const groups = () => JSON.stringify(s.bins.map((b) => b.rows.map((r) => [r[0], r[9]])));
  const inspect = () => {
    const current = groups();
    paint(true);
    if (groups() !== current) errors.push('lost or regrouped markers');
    paint(false);
    const targets = [
      ...s.spots.map(([u, v, i]): [number, number, number, string] => [
        u,
        v,
        s.step === i ? 18 : 12,
        'step ' + (i + 1),
      ]),
      ...s.bins.map(({ u, v, rows }): [number, number, number, string] => {
        if (!rows[0]) throw Error('Empty cluster');
        return [u, v, rows.length === 1 ? 11 : 13, 'id ' + rows[0][9]];
      }),
    ];
    for (const [u, v, r, id] of targets) {
      for (const ctl of document.querySelectorAll('.surface nav,#hint,#scale,.surface .frameStats')) {
        if (overlap(u + map.left, v + map.top, r, ctl)) errors.push([ctl.id || ctl.tagName, id]);
      }
    }
  };
  // Suppress the download while exercising the real export handler.
  await new Promise<number>(requestAnimationFrame);
  const download = Object.getOwnPropertyDescriptor(HTMLAnchorElement.prototype, 'click');
  HTMLAnchorElement.prototype.click = () => {};
  try {
    const png = document.getElementById('png');
    if (!png) throw Error('Missing PNG button');
    png.click();
    await new Promise<number>(requestAnimationFrame);
  } finally {
    if (download) Object.defineProperty(HTMLAnchorElement.prototype, 'click', download);
    else Reflect.deleteProperty(HTMLAnchorElement.prototype, 'click');
  }
  if (b.width && s.spots.some(([u, v]) => overlap(u + map.left, v + map.top, 12, scale)))
    errors.push('ruler after export');
  inspect();
  if (!s.spots.some((p) => p[2] === s.step)) errors.push('selected step missing');
  const marker = document.getElementById('marker');
  if (!marker) throw Error('Missing marker button');
  marker.click();
  paint(false);
  const message = document.getElementById('hint');
  if (!message) throw Error('Missing hint');
  const hint = message.getBoundingClientRect();
  focus(point[0], point[1], (hint.left + hint.right) / 2 - map.left, (hint.top + hint.bottom) / 2 - map.top);
  paint(false);
  inspect();
  if (!s.spots.some((p) => p[2] === s.step)) errors.push('step missing near hint');
  marker.click();
  const { visible } = await import('./src/markers.js');
  const id = [184130, 314666, 257914, 305004][s.tier];
  const row = visible().find((r) => r[9] === id);
  if (!row) throw Error('Expected marker ' + id);
  focus(row[1], row[2], left, top);
  paint(false);
  inspect();
  const pin = s.bins.find((t) => t.rows.includes(row));
  if (!pin) throw Error('Missing marker ' + row[9]);
  return { errors, x: pin.u + map.left, y: pin.v + map.top, ids: pin.rows.map((r) => [r[0], r[9]]) };
};

export const inspected = async () => {
  const { atlasState: s, info } = await import('./src/ui.js');
  if (info.hidden) return null;
  if (!s.inspected) throw Error('No inspected marker');
  return [s.inspected[0], s.inspected[9]];
};

export const materialTest = (source: string) => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const context = canvas.getContext('webgl2', { antialias: false });
  if (!context) throw Error('Missing WebGL 2');
  const gl = context;
  const created = gl.createProgram();
  if (!created) throw Error('Missing program');
  const program = created;
  function compile(type: number, text: string) {
    const s = gl.createShader(type);
    if (!s) throw Error('Missing shader');
    gl.shaderSource(s, '#version 300 es\nprecision highp float;\n' + text);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
      throw Error(gl.getShaderInfoLog(s) ?? 'Shader compilation failed');
    gl.attachShader(program, s);
  }
  compile(
    gl.VERTEX_SHADER,
    `
    uniform float kind;
    out vec3 pos;
    out float mat;
    void main(){
      vec2 xy=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);
      gl_Position=vec4(xy,0.,1.);
      mat=kind;
      pos=vec3(xy,0.);
    }`,
  );
  compile(
    gl.FRAGMENT_SHADER,
    `
    #define varying in
    #define texture2D texture
    #define gl_FragColor color
    out vec4 color;
    uniform vec3 cameraPosition;
    ` + source,
  );
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw Error(gl.getProgramInfoLog(program) ?? 'Program linking failed');
  gl.useProgram(program);
  const u = (name: string) => gl.getUniformLocation(program, name);
  gl.uniform3f(u('cameraPosition'), 0, 0, 2);
  gl.uniform1f(u('cut'), 10);
  gl.uniform1f(u('reach'), 35);
  // Zero lightVP isolates the material from the separate shadow pass.
  function sample(x: number, light: number) {
    gl.uniform3f(u('lamp'), x, 0, 1);
    gl.uniform1f(u('light'), light);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const pixels = new Uint8Array(64 * 64 * 4);
    gl.readPixels(0, 0, 64, 64, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    if (gl.getError() !== gl.NO_ERROR) throw Error('Readback failed');
    return pixels;
  }
  const stats = [];
  for (const id of [0, 2, 3, 4, 5, 9, 10, 11]) {
    gl.uniform1f(u('kind'), id);
    const a = sample(-1, 0),
      b = sample(1, 0),
      c = sample(-1, 4),
      d = sample(1, 4);
    stats.push([id, a.some((n, i) => n !== b[i]), c.some((n, i) => n !== d[i])]);
  }
  // Keep a single receiver fully occluded and move its projection by
  // less than one shadow texel across the edge of the light's frustum.
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.uniform1f(u('kind'), 2);
  gl.uniform1f(u('light'), 31);
  const receiver = (x: number, distance: number) => {
    gl.uniformMatrix4fv(u('lightVP'), false, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x - 1 / 64, 0, 0, 1]);
    gl.uniform3f(u('lamp'), 1 / 64, 1 / 64, distance);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const pixel = new Uint8Array(4);
    gl.readPixels(32, 32, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    if (gl.getError() !== gl.NO_ERROR) throw Error('Shadow readback failed');
    return Array.from(pixel.slice(0, 3));
  };
  return {
    stats,
    cone: [receiver(0.9799, 4), receiver(0.9801, 4)],
    range: [receiver(0, 14.999), receiver(0, 15.001)],
    interior: receiver(0, 4),
  };
};

export const headerBounds = () => {
  const box = (q: string) => {
    const el = document.querySelector(q);
    if (!el) throw Error('Missing ' + q);
    return el.getBoundingClientRect();
  };
  return [
    box('header').height,
    box('#map').top - box('#tier').bottom,
    box('#map').top - box('.mapTools .toolset').bottom,
  ];
};

export const sectionVisible = () => {
  const { visible, cap, cut } = window.probe.section();
  return visible && cap === cut;
};

export const campVisible = async () => {
  const { routes, poi } = await import('./src/catalog.js');
  const camp = routes[0]?.[0];
  const page = poi[0]?.find((row) => row[9] === camp?.[5]);
  if (!page || camp?.[6] !== 'camp') throw Error('Missing camp objective');
  const [, x, z, y] = page;
  return window.probe.clear(window.probe.eye(), { x, z, y });
};

export const lampMotion = () => {
  const { draw, canvas } = window.probe;
  const ctx = canvas.getContext('webgl2');
  if (!ctx) throw Error('Missing WebGL 2');
  const gl = ctx;
  const sample = (moving: boolean) => {
    draw(
      [109.3653091157451, 9.328127673849126, 243.6028707601955],
      0.32,
      -0.88,
      2.9500000059604643,
      true,
      false,
      moving,
      true,
    );
    const { width, height } = canvas;
    const data = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
    if (gl.getError() !== gl.NO_ERROR) throw Error('Invalid readback');
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i],
        g = data[i + 1],
        b = data[i + 2];
      if (r === undefined || g === undefined || b === undefined) throw Error('Missing channel');
      sum += r + g + b;
    }
    return { width, height, rgb: sum / (width * height * 3), data };
  };
  sample(false);
  const a = sample(true),
    b = sample(false);
  const equal = a.width === b.width && a.height === b.height && a.data.every((v, i) => v === b.data[i]);
  return { moving: [a.width, a.height, a.rgb], still: [b.width, b.height, b.rgb], equal };
};

export const reliefReady = () => {
  const t = document.getElementById('terrain');
  return t instanceof HTMLCanvasElement && t.width > 300;
};

export const reliefMotion = async () => {
  const el = document.querySelector<HTMLCanvasElement>('#terrain');
  const ctx = el?.getContext('2d');
  if (!el || !ctx) throw Error('Missing terrain');
  // Let the dialog finish sizing before exercising the very first zoom frame.
  await new Promise<number>(requestAnimationFrame);
  await new Promise<number>(requestAnimationFrame);
  const shot = () => {
    const ground = document.getElementById('reliefGround');
    const { width, height } = el;
    const p = ctx.getImageData(0, 0, width, height).data;
    if (!ground) return { width, height, p };
    const surface = document.createElement('canvas');
    surface.width = width;
    surface.height = height;
    const copy = surface.getContext('2d');
    if (!copy || !(ground instanceof HTMLCanvasElement)) throw Error('Missing ground layer');
    copy.drawImage(ground, 0, 0, width, height);
    const terrain = copy.getImageData(0, 0, width, height).data;
    const layers = new Uint8Array(p.length + terrain.length);
    layers.set(p);
    layers.set(terrain, p.length);
    return { width, height, p: layers };
  };
  el.dispatchEvent(new WheelEvent('wheel', { deltaY: -170, clientX: 700, clientY: 450, cancelable: true }));
  await new Promise<number>(requestAnimationFrame);
  const a = shot();
  await new Promise((resolve) => setTimeout(resolve, 300));
  await new Promise<number>(requestAnimationFrame);
  const b = shot();
  return {
    moving: [a.width, a.height],
    still: [b.width, b.height],
    equal: a.width === b.width && a.height === b.height && a.p.every((v, i) => v === b.p[i]) && a.p.some((v) => v),
  };
};

export const exposure = async (encoded: string) => {
  const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
  const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  const w = Math.floor(image.width / 5),
    h = Math.floor(image.height / 5);
  const ctx = new OffscreenCanvas(w, h).getContext('2d');
  if (!ctx) throw Error('Missing sampling context');
  ctx.drawImage(image, -Math.floor(image.width * 0.4), -Math.floor(image.height * 0.45));
  const pixels = ctx.getImageData(0, 0, w, h).data;
  let bright = 0,
    white = 0,
    mean = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i],
      g = pixels[i + 1],
      b = pixels[i + 2];
    if (r === undefined || g === undefined || b === undefined) throw Error('Missing channel');
    if (r >= 250) bright++;
    if (Math.min(r, g, b) >= 245) white++;
    mean += (r + g + b) / 3;
  }
  return [bright / (w * h), white / (w * h), mean / (w * h)];
};

export const clickButton = (button: HTMLButtonElement) => button.click();

export const orbitReady = () => window.orbitProbe?.mode === 'Orbit';

export const orbitPose = () => window.orbitProbe;

export const changedYaw = (yaw: number) => window.orbitProbe.yaw !== yaw;

export const orbitZoom = () => window.orbitProbe.zoom;

export const settledZoom = async () => {
  await new Promise<number>(requestAnimationFrame);
  return window.orbitProbe.zoom;
};

export async function planCluster() {
  const { atlasState, c } = await import('./src/ui.js');
  const { paint } = await import('./src/map.js');
  paint(false);
  const cluster = atlasState.bins.find((bin) => bin.rows.length > 1);
  if (!cluster) throw Error('No grouped markers on the plan');
  const { left, top } = c.getBoundingClientRect();
  return [left + cluster.u, top + cluster.v];
}

export function mapNavigation(header: HTMLElement) {
  const issues: string[] = [];
  const controls = header.ownerDocument.querySelectorAll('#destinations button, #marker, #goal3, #settings3');
  if (controls.length !== 8) issues.push('Missing navigation control');
  for (const button of controls) {
    const text = button.querySelector('span');
    const label = text?.textContent.trim();
    if (!label || button.ariaLabel !== label || !button.getAttribute('title')) issues.push(button.id + ': name');
    if (!text?.clientWidth || !button.closest('#destinations')) continue;
    const rect = button.getBoundingClientRect();
    const span = text.getBoundingClientRect();
    if (span.left < rect.left + 2 || span.right > rect.right - 2 || text.scrollWidth > text.clientWidth + 1)
      issues.push(button.id + ': spacing');
  }
  const pick = header.querySelector<HTMLSelectElement>('#classPick');
  const ctx = document.createElement('canvas').getContext('2d');
  if (!pick || !ctx) throw Error('Missing class selector or canvas');
  const style = getComputedStyle(pick);
  ctx.font = style.font;
  ctx.letterSpacing = style.letterSpacing;
  const width = ctx.measureText(pick.selectedOptions[0]?.textContent ?? '').width;
  const available = pick.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  if (width > available + 1) issues.push('classPick: ' + width + ' in ' + available);
  return issues;
}

// The scene is already streamed around this position by lampTest. Vary
// height only, so each frame samples the same rooms and cut geometry.
export const orbitExposure = (range: number) => {
  const { draw, canvas } = window.probe;
  const gl = canvas.getContext('webgl2');
  if (!gl) throw Error('Missing WebGL 2');
  draw([109.3653091157451, range + 0.7, 243.6028707601955], 0.32, -1.5, 2.5, true, true, false, false, true, range);
  const w = Math.floor(canvas.width * 0.4),
    h = Math.floor(canvas.height * 0.4);
  const pixels = new Uint8Array(w * h * 4);
  gl.readPixels(
    Math.floor(canvas.width * 0.3),
    Math.floor(canvas.height * 0.3),
    w,
    h,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    pixels,
  );
  if (gl.getError() !== gl.NO_ERROR) throw Error('Orbit readback failed');
  const levels: number[] = [];
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i],
      g = pixels[i + 1],
      b = pixels[i + 2];
    if (r === undefined || g === undefined || b === undefined) throw Error('Missing RGB channel');
    levels.push(Math.round((r * 21 + g * 72 + b * 7) / 100));
  }
  levels.sort((a, b) => a - b);
  const p = (percent: number) => levels[Math.floor((levels.length * percent) / 100)];
  return { low: p(10), high: p(90), peak: p(99), image: canvas.toDataURL() };
};

// Vary only eye height across Fly's aerial threshold. The user-set cut
// prevents an automatic roof change from hiding a lighting discontinuity.
export function flyExposure() {
  const { draw, canvas } = window.probe;
  const gl = canvas.getContext('webgl2');
  if (!gl) throw Error('Missing WebGL 2');
  const sample = (height: number, lit: boolean) => {
    draw([109.3653091157451, height, 243.6028707601955], 0.32, -1.2, 2.5, lit, false, true, height > 4, true);
    const pixels = new Uint8Array(canvas.width * canvas.height * 4);
    gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    if (gl.getError() !== gl.NO_ERROR) throw Error('Fly readback failed');
    let sum = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const r = pixels[i],
        g = pixels[i + 1],
        b = pixels[i + 2];
      if (r === undefined || g === undefined || b === undefined) throw Error('Missing channel');
      sum += 0.21 * r + 0.72 * g + 0.07 * b;
    }
    return (4 * sum) / pixels.length;
  };
  const below = sample(3.999, true),
    above = sample(4.001, true);
  const offBelow = sample(3.999, false),
    offAbove = sample(4.001, false);
  const repeat = sample(3.999, true);
  return { below, above, offBelow, offAbove, repeat };
}

// Set only the Fly pose. The normal frame, section, streaming and lighting
// paths still run. The eye is 1.53 m above the stored camera foot.
export function exposeFlight() {
  window.inspectFlight = (points) => {
    const canvas = document.getElementById('exScene');
    if (!canvas) throw Error('Missing flight canvas');
    return points.map((point) => {
      const p = world.project(...point);
      return p && world.inspect((2 * p[0]) / canvas.clientWidth - 1, 1 - (2 * p[1]) / canvas.clientHeight);
    });
  };
  const hits = () => [0, -0.4, -0.7, -0.9].map((y) => world.pick(0, y));
  let delivered: FlightHits | undefined;
  window.flightState = (watch) => {
    if (watch) {
      const panel = document.getElementById('explorer');
      if (!panel || world.hasOverview) throw Error('Expected pending overview');
      // Delivery changes the status before the next frame presents the new mesh.
      const observer = new MutationObserver(() => {
        if (!world.hasOverview) return;
        observer.disconnect();
        delivered = hits();
      });
      observer.observe(panel, { attributeFilter: ['data-state'] });
    }
    return { foot, focus: focusPoint && [focusPoint.x, focusPoint.y, focusPoint.z], hits: hits(), delivered };
  };
  window.positionFly = async ([angle, heading, height = 30, free, x = 78.2, z = 222.4]) => {
    if (mode !== 'Fly') throw Error('Expected Fly camera');
    if (free) focusPoint = null;
    foot = [x, height, z];
    pitch = angle;
    yaw = heading;
    schedule();
    await new Promise<number>(requestAnimationFrame);
    return [...foot, pitch, yaw];
  };
}
export const setFlight = (pose: Flight) => window.positionFly(pose);
export const inspectFlight = (points: Vec[]) => window.inspectFlight(points);
export const flightState = (watch = false) => window.flightState(watch);
