import { probeFrame, recordFrame } from './frame-stats.js';
import { closestBadge, markerSummary, placeLabel } from './comparison.js';
import { decorate, pointKeys, describe } from './art.js';
import { $, atlasState, key } from './ui.js';
import { translate as tr, compass } from './language.js';
import { outlinesPath, planDetails, paintContours } from './contours.js';
import { chamber } from './containers.js';
import {
  containers,
  contours,
  surveys,
  groups,
  routes,
  pointInfo,
  interactionIndex,
  linkedPoints,
} from './catalog.js';
import { isLiveGroup, containerLoot, liveCreatures } from './map-layers.js';
import { attachGeometry, linkButtons, markerQuery, outline } from './interactions.js';
import { layoutScene, paintPoints } from './interiors.js';
import { visible, detailZoom } from './markers.js';
import { finished } from './storage.js';
import { sceneScale, flyDelta, miniTarget, miniSpan } from './spectator.js';
import { navigation } from './walk.js';

/**
 * @typedef {import('./map-layers.js').Row} Row
 * @typedef {import('./foundations.js').Terrain} Terrain
 * @typedef {import('./relief.js').Point} MapPoint
 * @typedef {import('./interactions.js').Position} Position
 * @typedef {ReturnType<typeof chamber>} Frame
 * @typedef {import('./interactions.js').Marker & {row?: Row, frame?: Frame}} Focus
 * @typedef {Focus & {
 *   title: string, color: string, text: string, step?: number, hero?: boolean, note?: boolean,
 *   flag?: string, hint?: string, stock?: import('./art.js').Inventory,
 *   anchor?: Position
 * } & ({group: number, boxes: import('./interactions.js').Vec[][]} | {boxes?: undefined})} Pin
 * @typedef {{u: number, v: number, a: Pin, items?: Pin[]}} Target
 * @typedef {'Fly' | 'Walk' | 'Orbit'} Mode
 * @typedef {'relief' | 'plan'} View
 */

/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 */
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
/** @param {number} n */
const metres = (n) => n.toFixed(1) + tr(' m');
/**
 * @param {Position} p
 * @param {Position} q
 */
const distance = (p, q) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
/**
 * @param {number[]} coords
 * @returns {Focus}
 */
const position = ([x, y, z]) => ({ x, y, z });

/**
 * @param {Terrain} model
 * @param {number} tier
 * @returns {(p: Position, yaw: number, points: (Position & {color: string})[]) => void}
 */
function minimap(model, tier) {
  const map = document.createElement('canvas');
  map.width = map.height = 1920;
  const c = /** @type {CanvasRenderingContext2D} */ (map.getContext('2d'));
  c.setTransform(4, 0, 0, 4, 200, 200);
  c.beginPath();
  for (let j = 0; j < model.faces.length && model.faces[j] * 3 < model.floorCount; j += 4) {
    for (let i = 0; i < 3; i++) {
      const k = model.faces[j + i] * 3;
      if (!i) c.moveTo(model.xyz[k], model.xyz[k + 1]);
      else c.lineTo(model.xyz[k], model.xyz[k + 1]);
    }

    c.closePath();
  }

  c.fillStyle = '#556967';
  c.fill();
  paintContours(c, planDetails(tier + 1, contours[tier]), 4, true);
  const walls = outlinesPath(surveys[tier].walls);
  c.fillStyle = '#142325';
  c.fill(walls, 'evenodd');
  c.strokeStyle = '#acaaa0';
  c.lineWidth = 0.14;
  c.stroke(walls);
  const g = /** @type {CanvasRenderingContext2D} */ (
    /** @type {HTMLCanvasElement} */ ($('exMini').firstElementChild).getContext('2d')
  );

  return (p, yaw, points) => {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#0d1b20';
    g.fillRect(0, 0, 276, 276);
    g.translate(138, 138);
    const span = miniSpan * 4;
    g.drawImage(
      map,
      200 + p.x * 4 - span / 2,
      200 + p.z * 4 - span / 2,
      span,
      span,
      -138,
      -138,
      276,
      276,
    );
    for (const a of points) {
      g.fillStyle = a.color;
      g.beginPath();
      g.arc((a.x - p.x) * (276 / miniSpan), (a.z - p.z) * (276 / miniSpan), 8, 0, Math.PI * 2);
      g.fill();
    }

    g.fillStyle = '#ffe2aa';
    g.textAlign = 'center';
    g.font = 'bold 25px system-ui';
    g.fillText(tr('N'), 0, -105);
    g.rotate(yaw);
    g.fillStyle = '#92f6da30';
    g.beginPath();
    g.moveTo(0, 0);
    g.arc(0, 0, 95, -2.22, -0.92);
    g.fill();
    g.fillStyle = '#a8fee2';
    g.strokeStyle = '#132329';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(0, -23);
    g.lineTo(-15, 16);
    g.lineTo(0, 9);
    g.lineTo(15, 16);
    g.closePath();
    g.stroke();
    g.fill();
  };
}

/**
 * @param {number} tier
 * @param {Terrain} model
 * @param {MapPoint | null} start
 * @param {number[]} heights
 * @param {(point: MapPoint, view?: View) => void} back
 */
export async function explore(tier, model, start, heights, back) {
  const d = $('explorer'),
    canvas = $('exScene'),
    labels = $('exLabels'),
    g = /** @type {CanvasRenderingContext2D} */ (labels.getContext('2d'));
  const tools = $('exTools'),
    card = $('exCard'),
    note = $('exStatus'),
    pad = $('exPad'),
    stickHandle = /** @type {HTMLElement} */ (pad.firstElementChild),
    speedLabel = /** @type {HTMLElement} */ ($('exSpeed').querySelector('strong'));
  const ctrl = new AbortController();
  /**
   * @template {string} K
   * @param {EventTarget} el
   * @param {K} name
   * @param {(event: K extends keyof WindowEventMap ? WindowEventMap[K] : Event) => void} fn
   * @param {AddEventListenerOptions} [opts]
   */
  const on = (el, name, fn, opts = {}) =>
    el.addEventListener(name, /** @type {EventListener} */ (fn), { ...opts, signal: ctrl.signal });
  /**
   * @param {string} id
   * @param {(event: MouseEvent) => void} fn
   */
  const click = (id, fn) => on($(id), 'click', fn);
  /** @type {Set<string>} */
  const keys = new Set(),
    /** @type {Map<number, {x: number, y: number, drag: boolean}>} */
    touches = new Map();
  let pending = 0,
    movingUntil = 0,
    clock = 0,
    /** @type {ReturnType<typeof import('./dungeon.js').dungeon>} */
    world,
    /** @type {Pin | undefined | null} */
    selected,
    /** @type {number[]} */
    foot,
    /** @type {number[]} */
    eye,
    /** @type {number} */
    yaw,
    /** @type {number} */
    pitch,
    /** @type {Mode} */
    mode = 'Fly',
    /** @type {Focus | null} */
    focusPoint,
    speedFactor = 1,
    zoom = 11;
  let stickX = 0,
    stickZ = 0,
    lift = 0,
    autoFace = true,
    /** @type {Target[]} */
    targets = [],
    findView = false,
    ready = false;
  const nav = navigation(model),
    mini = minimap(model, tier);
  const objectives = routes[tier].map(([x, z, title, , hint], step) => ({
    x,
    z,
    y: heights[step],
    title,
    hint: atlasState.veil ? '' : hint,
    step,
    color: finished(key(step)) ? '#95dbbf' : '#ffd28c',
    text: String(step + 1),
  }));
  const goal = objectives[atlasState.step] || objectives[0];
  const showGoal = $('number').checked && !$('heightFilter').selectedIndex;
  const steps = objectives.filter(
    (a) => showGoal && (!atlasState.veil || a === goal || finished(key(a.step))),
  );

  function hero() {
    const live = atlasState.live;

    return live?.tier === tier + 1 && live.point
      ? {
          x: live.point[0],
          y: live.y,
          z: live.point[1],
          title: tr('Hero'),
          text: '●',
          color: '#86ffcf',
          hero: true,
        }
      : null;
  }

  /** @type {import('./containers.js').Container[]} */
  const models = atlasState.veil ? [] : containers[tier];
  /** @type {ReadonlyMap<Row[9] | undefined, Frame>} */
  const frames = new Map(models.map((row) => [row[0], chamber(row)]));
  /** @type {Map<Row[9], Pin>} */
  const byId = new Map();
  /** @type {Pin[]} */
  const points = [];
  /** @type {Set<Row>} */
  const activeRows = new Set();
  /** @type {import('./interactions.js').Query<Pin>} */
  let query;

  let allowWaypoint = true;
  const index = interactionIndex[tier];

  /**
   * @param {Row} row
   * @returns {Pin}
   */
  function markerFor(row) {
    const [group, x, z, y, title, , , , , id, meta] = row;
    const [, color, text] = groups[group];
    const key = group === 7 ? id : meta?.containerId;

    return attachGeometry(
      { x, z, y, title, group, id, color, text, row, frame: frames.get(key) },
      index,
    );
  }

  const noteGroup = groups.length;
  const styles = [...groups, [tr('Custom marker'), '#f39863', '✦']];
  const notes = atlasState.notes
    .filter((row) => row[0] === tier)
    .map(([, x, z, title]) => ({
      x,
      z,
      title,
      y: nav.ground(x, z, 0) ?? 0,
      note: true,
      color: '#f39863',
      text: '✦',
    }));
  let detailed = true;
  /** @type {{a: Pin, shape: Path2D}[]} */
  let shapes = [];
  /** @type {Pin[]} */
  let pile = [],
    itemIndex = 0;

  function refreshPoints() {
    points.length = 0;
    points.push(...steps, ...notes);
    byId.clear();
    activeRows.clear();
    for (const row of visible(detailed ? detailZoom : 0, tier)) {
      const group = row[0];

      const point = markerFor(row);
      const key = group === 7 ? point.id : row[10]?.containerId;
      // Mesh taps prefer the Live reading. Keep both explicitly enabled
      // rows in the marker group, just as the plan and relief do.
      if (key != null && (!byId.has(key) || group === containerLoot)) byId.set(key, point);

      activeRows.add(row);
      points.push(point);
    }

    query = markerQuery(points);
  }

  on(window, 'atlas-layers', () => {
    allowWaypoint = false;
    refreshPoints();
    targets = [];
    shapes = [];
    schedule();
  });

  refreshPoints();
  on(window, 'atlas-loot', () => {
    refreshPoints();
    targets = [];
    shapes = [];
    if (pile.some((a) => isLiveGroup(a.group))) {
      const latest = new Map(points.filter((a) => isLiveGroup(a.group)).map((a) => [a.id, a]));
      const updated = pile.map((a) => (isLiveGroup(a.group) ? latest.get(a.id) : a));
      const current = updated[itemIndex];
      const kept = updated.filter((a) => a !== undefined);
      setPile(current ? kept : [], current ? kept.indexOf(current) : 0);
    }

    if (selected?.group === 7 && !card.hidden) updateCard(selected);
    if (selected && isLiveGroup(selected.group)) {
      const { id, group } = selected;
      const update = points.find((p) => p.id === id && p.group === group);
      if (!card.hidden && update) updateCard(update);
      else if (!update) card.hidden = true;
      selected = update;
    }

    schedule();
  });

  /** @type {Focus} */
  const origin = start
    ? {
        x: start.u,
        y: start.h,
        z: start.v,
        frame: frames.get(start.group === 7 ? start.id : start.row?.[10]?.containerId),
      }
    : goal;

  /** @param {Focus} p */
  function aim(p) {
    if (!p.frame || $('exOriginal').checked) return p;
    const { x, y, z } = p.frame;

    return { x, y: y - 0.7, z };
  }

  /** @param {'ready' | 'loading' | 'missing' | 'unsupported' | 'error'} phase */
  function showStatus(phase) {
    if (ctrl.signal.aborted) return;
    note.hidden = phase === 'ready';
    // The last upload can finish inside draw(), after the heading check.
    if (phase === 'ready' && d.dataset.state !== phase && autoFace && mode === 'Walk') schedule();
    d.dataset.state = phase;
    note.textContent =
      phase === 'ready'
        ? ''
        : phase === 'loading'
          ? tr('Loading rooms…')
          : phase === 'missing'
            ? tr('Some rooms are unavailable. Check your connection and reopen the scene.')
            : phase === 'unsupported'
              ? tr('3D requires WebGL 2 and gzip support. You can still use 2.5D.')
              : tr('Could not load the scene. Check your connection and try again.');
  }

  function schedule(moving = false) {
    if (!d.open || ctrl.signal.aborted) return;
    // Movement affects the upload budget only. No deferred redraw on release.
    if (moving) movingUntil = performance.now() + 170;
    if (!pending) pending = requestAnimationFrame(frame);
  }

  /** @param {boolean} open */
  function options(open) {
    if (!card.hidden || tools.hidden === open) schedule();
    tools.hidden = !open;
    $('exOptions').setAttribute('aria-expanded', String(open));
    card.hidden = true;
    if (open) {
      unlock();
      reset();
    } else canvas.focus();
  }

  function unlock() {
    if (document.pointerLockElement === canvas) document.exitPointerLock();
  }

  async function lock() {
    if (document.pointerLockElement === canvas) {
      unlock();

      return;
    }

    if (!canvas.requestPointerLock || mode === 'Orbit') return;
    canvas.focus();
    try {
      await canvas.requestPointerLock();
    } catch {
      lockError();
    }
  }

  function lockError() {
    $('exTip').textContent = tr('Mouse capture unavailable · Drag to look');
  }

  on(document, 'pointerlockerror', lockError);
  on(document, 'pointerlockchange', () => {
    const locked = document.pointerLockElement === canvas;
    d.classList.toggle('locked', locked);
    $('exTip').textContent = locked ? tr('Esc to release the mouse') : tip();
    reset();
  });

  function tip() {
    return mode === 'Orbit'
      ? tr('Click the floor to move · Scroll to zoom')
      : mode === 'Fly'
        ? tr('WASD · E/Q height · Shift boost · L mouse')
        : tr('Drag to look around · WASD to move');
  }

  /** @param {Mode} next */
  function setMode(next) {
    if (mode !== next) {
      reset();
      if (next === 'Walk') {
        const p = focusPoint || position(foot);
        const floor = nav.snap(p.x, p.z, p.y);
        if (!floor) return;
        foot = floor;
        pitch = -0.12;
        yaw = nav.heading(foot);
        autoFace = true;
      } else if (next === 'Orbit') {
        unlock();
        const center = !focusPoint && eye && world?.pick(0, 0);
        const target = focusPoint || position(center || foot);
        const at = aim(target);
        foot = [at.x, at.y, at.z];
        pitch = target.frame ? -0.57 : -0.82;
        zoom = target.frame?.range ?? 11;
      } else if (mode === 'Orbit' && eye) {
        foot = [eye[0], eye[1] - 1.53, eye[2]];
      }
    }

    mode = next;
    for (const name of ['Walk', 'Fly', 'Orbit'])
      $('ex' + name).setAttribute('aria-pressed', String(name === mode));
    $('exLift').hidden = mode === 'Walk' || (mode === 'Orbit' && pad.hidden);
    $('exLock').hidden = !canvas.requestPointerLock || mode === 'Orbit';
    $('exSpeed').hidden = mode !== 'Fly';
    $('exTip').textContent = tip();
    options(false);
    schedule();
  }

  /** @param {Focus} p */
  function visit(p) {
    const floor = mode === 'Walk' ? nav.snap(p.x, p.z, p.y) : null;
    if (mode === 'Walk' && !floor) return;
    focusPoint = p;
    findView = !!p.frame && mode !== 'Walk' && !$('exOriginal').checked;
    const at = aim(p);
    zoom = p.frame?.range ?? 11;
    pitch = mode === 'Walk' ? -0.12 : p.frame ? -0.57 : -0.88;
    foot = floor ?? [at.x, at.y, at.z];
    yaw = mode === 'Walk' ? nav.heading(foot) : (p.frame?.yaw ?? 0.32);
    if (mode === 'Fly') {
      const offset = flyDelta(yaw, pitch, 0, -1, 0, zoom);
      foot = foot.map((v, i) => v + offset[i]);
      foot[1] -= 0.83;
    }

    autoFace = mode === 'Walk';
    if ($('exSlice').checked && +$('exHeight').value < p.y + 1.7)
      $('exHeight').value = String(p.y + 2.5);
    options(false);
    schedule();
  }

  /**
   * @param {number} delta
   * @param {WheelEvent} [event]
   */
  function dolly(delta, event) {
    focusPoint = null;
    if (mode === 'Orbit') {
      const next = clamp(zoom * Math.exp(delta), 3, 30);
      if (event && world) {
        const box = canvas.getBoundingClientRect();
        const at = world.pick(
          (2 * (event.clientX - box.left)) / box.width - 1,
          1 - (2 * (event.clientY - box.top)) / box.height,
        );
        if (at) {
          for (const i of [0, 2]) foot[i] += (at[i] - foot[i]) * (1 - next / zoom);
        }
      }

      zoom = next;
    } else if (mode === 'Fly') {
      const v = flyDelta(
        yaw,
        pitch,
        0,
        -Math.sign(delta),
        0,
        Math.abs(delta) * Math.max(8, Math.abs(foot[1])) * speedFactor,
      );
      foot = foot.map((n, i) => n + v[i]);
    }
  }

  /**
   * @param {Pin[]} items
   * @param {number} index
   */
  function setPile(items, index) {
    pile = items;
    itemIndex = index;
    const next = $('exNext');
    next.hidden = pile.length < 2;
    next.textContent = next.hidden ? '' : index + 1 + ' / ' + pile.length + ' ›';
  }

  /**
   * @param {Pin} p
   * @param {Pin[]} [items]
   * @param {number} [index]
   */
  function select(p, items = [], index = 0) {
    setPile(items, index);
    unlock();
    selected = p;
    options(false);
    updateCard(p);
    const links = linkedPoints(tier, p.row, atlasState.veil);
    linkButtons($('exLinks'), p.row, links, tr, compass, (row) => {
      allowWaypoint = true;
      const target = markerFor(row);
      visit(target);
      select(target);
    });
    card.scrollTop = 0;
    $('exBody').scrollTop = 0;
    card.hidden = false;
    schedule();
  }

  // Passive observations must preserve pointer lock, options and reading position.
  /** @type {string | undefined} */
  let artSignature;

  /** @param {Pin} p */
  function updateCard(p) {
    const title = p.title || tr('Map point');
    const heading = /** @type {HTMLElement} */ (card.querySelector('b'));
    const { hint, flag, stock } = p.row ? pointInfo(tier, p.row, atlasState.veil) : p;
    const sprites = atlasState.veil ? [] : pointKeys(p.row);
    const signature = sprites.join('\0');
    if (heading.textContent !== title || artSignature !== signature) {
      heading.textContent = title;
      decorate(heading, sprites);
      artSignature = signature;
    }

    const body = /** @type {HTMLParagraphElement} */ (card.querySelector('p'));
    describe(body, hint || '', stock);
    body.hidden = !hint && !stock;
    const text = markerSummary(
      p,
      tier,
      atlasState.live,
      p.note ? tr('Custom marker') : p.group == null ? undefined : groups[p.group]?.[0],
      flag,
      tr,
    );
    if ($('exMeta').textContent !== text) $('exMeta').textContent = text;
  }

  /** @param {number} dt */
  function move(dt) {
    /** @param {string} code */
    const k = (code) => Number(keys.has(code));
    const side = k('KeyD') - k('KeyA') + stickX,
      forward = k('KeyW') - k('KeyS') - stickZ;
    const rise = Math.max(k('KeyE'), k('Space')) - k('KeyQ') + lift;
    const turn = k('ArrowRight') - k('ArrowLeft'),
      tilt = k('ArrowUp') - k('ArrowDown');
    if (!(side || forward || rise || turn || tilt)) return false;
    focusPoint = null;
    autoFace = false;
    card.hidden = true;
    yaw += turn * dt * 1.9;
    pitch += tilt * dt * 1.4;
    const speed =
      mode === 'Walk'
        ? 2.9
        : mode === 'Orbit'
          ? zoom * 0.68
          : speedFactor * Math.max(7, Math.abs(foot[1]) * 0.75);
    if (mode === 'Fly') {
      const velocity = flyDelta(
        yaw,
        pitch,
        side,
        forward,
        rise,
        speed * dt * (k('ShiftLeft') || k('ShiftRight') ? 3 : 1),
      );
      foot = foot.map((v, i) => v + velocity[i]);

      return true;
    }

    const amount =
      (speed * dt * (k('ShiftLeft') || k('ShiftRight') ? 2 : 1)) /
      Math.max(1, Math.hypot(side, forward));
    const dx = amount * (Math.cos(yaw) * side + Math.sin(yaw) * forward);
    const dz = amount * (Math.sin(yaw) * side - Math.cos(yaw) * forward);
    if (mode === 'Walk') foot = world.step(foot, nav.advance(foot, dx, dz));
    else {
      foot[0] += dx;
      foot[2] += dz;
      zoom *= Math.exp(-rise * dt * 1.5);
    }

    return true;
  }

  /** @param {number} now */
  function frame(now) {
    pending = 0;
    if (!world || !d.open) return;
    const dt = clamp((now - clock) / 1000, 0, 0.09);
    clock = now;
    if (autoFace && ready && d.dataset.state === 'ready' && mode === 'Walk') {
      yaw = world.face([foot[0], foot[1] + 1.53, foot[2]], yaw);
      autoFace = false;
    }

    if (move(dt)) schedule(true);

    const orbit = mode === 'Orbit';
    zoom = clamp(zoom, focusPoint?.frame ? 1.4 : 3, 30);
    pitch = orbit ? clamp(pitch, -1.54, -0.16) : clamp(pitch, -1.51, 1.51);
    if (mode !== 'Walk') {
      const margin = mode === 'Fly' ? Math.max(32, foot[1]) : 32;
      foot[0] = clamp(foot[0], -margin, 348 + margin);
      foot[2] = clamp(foot[2], -margin, 373 + margin);
      foot[1] = clamp(foot[1], -35, 30);
    }

    const [x, y, z] = foot;
    eye = orbit
      ? [
          x - Math.sin(yaw) * zoom * Math.cos(pitch),
          y + 0.7 - zoom * Math.sin(pitch),
          z + Math.cos(yaw) * zoom * Math.cos(pitch),
        ]
      : [x, y + 1.53, z];
    const aerial = mode === 'Fly' && eye[1] > 4;
    const cut = $('exSlice').checked
      ? +$('exHeight').value
      : orbit
        ? y + 2.15
        : aerial && pitch < -0.25
          ? Math.max(2.8, Math.min(eye[1] - 0.4, (focusPoint?.y ?? 0) + 2.8))
          : 70;
    const level = $('exSlice').checked ? metres(cut) : '';
    if ($('exLevel').value !== level) $('exLevel').value = level;
    const drawn = world.draw(
      eye,
      yaw,
      pitch,
      cut,
      $('exLamp').getAttribute('aria-pressed') === 'true',
      orbit,
      now < movingUntil,
      aerial,
      probeFrame(labels),
    );
    if (d.dataset.state !== 'unsupported') {
      recordFrame(
        labels,
        'WebGL 2',
        now,
        [x, y, z, yaw, pitch, zoom, cut],
        !world.streaming && (d.dataset.state === 'ready' || d.dataset.state === 'missing'),
        !!drawn,
      );
    }

    // Resolve the initial view once, after the room has streamed in. An
    // alcove can put the nominal camera behind the opposite wall.
    if (findView && d.dataset.state === 'ready') {
      findView = false;
      const target = focusPoint?.frame;
      if (target && mode !== 'Walk' && !world.seesContainer(eye, target)) {
        for (const [turn, scale, tilt] of [
          [0, 0.7, pitch],
          [-0.6, 0.8, pitch],
          [0.6, 0.8, pitch],
          [0, 0.8, -1.1],
          [-1.35, 0.8, pitch],
          [1.35, 0.8, pitch],
          [Math.PI, 0.8, pitch],
        ]) {
          const offset = flyDelta(yaw + turn, tilt, 0, -1, 0, zoom * scale);
          const next = [target.x + offset[0], target.y + offset[1], target.z + offset[2]];
          if (!world.seesContainer(next, target)) continue;
          yaw += turn;
          zoom *= scale;
          pitch = tilt;
          if (!orbit) foot = [next[0], next[1] - 1.53, next[2]];
          schedule();

          return;
        }
      }
    }

    const live = hero(),
      p = position(foot);
    if ($('exHero').hidden !== !live) $('exHero').hidden = !live;
    const name = world.simplified(x, z) ? tr('Simplified geometry') : tierName;
    if ($('exName').textContent !== name) $('exName').textContent = name;
    const coords = [
      compass[((Math.round((yaw * 4) / Math.PI) % 8) + 8) % 8],
      'X ' + x.toFixed(1),
      'Z ' + z.toFixed(1),
      'Y ' + (mode === 'Fly' ? eye[1] : y).toFixed(1),
    ].join('  ');
    if ($('exCoords').value !== coords) $('exCoords').value = coords;
    const range = metres(distance(goal, p));
    const output = /** @type {HTMLElement} */ ($('exGoal').querySelector('strong'));
    if (output.textContent !== range) output.textContent = range;
    const pins = $('exPins').checked;
    mini(p, yaw, pins ? (live ? [live, ...steps] : steps) : []);
    const w = canvas.clientWidth,
      h = canvas.clientHeight,
      ratio = Math.min(devicePixelRatio, 2);
    if (labels.width !== Math.floor(w * ratio) || labels.height !== Math.floor(h * ratio)) {
      labels.width = w * ratio;
      labels.height = h * ratio;
    }

    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, w, h);
    targets = [];
    shapes = [];
    if (!pins && !live) return;
    const showDetail = !orbit || sceneScale(h, zoom) >= detailZoom;
    if (detailed !== showDetail) {
      detailed = showDetail;
      refreshPoints();
    }

    g.font = 'bold 13px system-ui';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    // Treat the destination as a waypoint while the camera is focused on it.
    // Wall-mounted lamps may sit just inside the wall mesh.
    let waypoint;
    const destination =
      !card.hidden && selected?.row ? selected : focusPoint === origin ? start : focusPoint;
    // A deliberate jump may target a layer that is currently hidden.
    if (
      allowWaypoint &&
      destination?.row &&
      !isLiveGroup(destination.group) &&
      !activeRows.has(destination.row)
    ) {
      waypoint = markerFor(destination.row);
    }

    /** @param {Pin} a */
    const focused = (a) => a.group != null && a.group === destination?.group && a.id === destination.id;
    // Match the detailed scene's 120 m far plane. The projection below
    // clips the sides of the camera view before any visibility rays.
    // If pins are off, the early return above guarantees a live hero.
    const use = pins
      ? query(p, orbit ? zoom * 1.65 : 120, cut, false, goal, destination, live, waypoint)
      : [/** @type {Pin} */ (live)];
    const original = $('exOriginal').checked;
    const bounds = canvas.getBoundingClientRect();
    const controls = [];
    // The scene canvas and its controls are direct children of .exView.
    for (const element of /** @type {HTMLCollectionOf<HTMLElement>} */ (
      /** @type {HTMLElement} */ (canvas.parentElement).children
    )) {
      if (element === canvas || element === labels || element.hidden) continue;
      const r = element.getBoundingClientRect();
      if (r.width && r.height)
        controls.push([
          r.left - bounds.left - 18,
          r.right - bounds.left + 18,
          r.top - bounds.top - 18,
          r.bottom - bounds.top + 18,
        ]);
    }

    /** @type {import('./comparison.js').Pixel[]} */
    const placed = [];
    /** @type {[number,number,number,number,Pin][]} */
    const projected = [];
    for (const a of use) {
      const frame = !original && a.frame;
      const anchor = a.anchor;
      const q = frame
        ? world.project(frame.x, frame.y, frame.z)
        : anchor
          ? world.project(anchor.x, anchor.y, anchor.z)
          : world.project(
              a.x,
              a.y + (a.step != null ? 1.1 : a.group === 22 || a.group === liveCreatures ? 0.9 : 0.48),
              a.z,
            );
      if (!q) continue;
      const [x, center] = q;
      const y = frame
        ? Math.max(16, (world.project(frame.x, frame.top, frame.z)?.[1] ?? center) - 21)
        : center;

      const highlighted = focused(a);
      if (
        mode === 'Walk' &&
        (a.group != null || a.note) &&
        !highlighted &&
        !world.clear(eye, frame || a)
      )
        continue;
      const shape =
        a.boxes &&
        !frame &&
        (highlighted || mode === 'Walk' || (distance(p, a) < 18 && world.clear(eye, a)))
          ? outline(g, a, world.project, highlighted)
          : null;
      if (shape && a.group !== 23) shapes.push({ a, shape });
      // Keep waypoints, the hero and the inspected object individually
      // reachable. The rest use the same clustering and symbols as the map.
      if (!highlighted && !a.hero && a.step == null) {
        projected.push([a.group ?? noteGroup, x, y, 0, a]);
        continue;
      }

      const [u, v] = placeLabel(x, y, w, h, controls, placed, 18, 32);
      placed.push([u, v]);
      targets.push({ u, v, a });
      if (frame || x !== u || y !== v) {
        g.beginPath();
        g.strokeStyle = a.color;
        g.lineWidth = 1.4;
        g.moveTo(u, v);
        g.lineTo(x, frame ? y + 21 : y);
        g.stroke();
      }

      g.lineWidth = 2;
      g.fillStyle = '#0b181df5';
      g.strokeStyle = a.color;
      g.beginPath();
      if (a.group === 22) {
        g.moveTo(u, v - 14);
        g.lineTo(u + 14, v + 10);
        g.lineTo(u - 14, v + 10);
        g.closePath();
      } else g.arc(u, v, a === goal || highlighted ? 15 : 12, 0, 2 * Math.PI);
      g.fill();
      g.stroke();
      g.fillStyle = a.color;
      g.fillText(a.group === 22 ? '!' : a.text, u, v + (a.group === 22 ? 2 : 0));
    }

    // Layout groups projected pins. After recording each hit target we only
    // need its map rows (or note group) for the shared badge painter.
    /** @type {import('./interiors.js').Bin<(typeof projected)[number] | import('./interiors.js').Marker>[]} */
    const bins = layoutScene(projected, (x, y) => [x, y], w, h, placed, 0, controls);
    for (const bin of bins) {
      const items = /** @type {typeof projected} */ (bin.rows).map((row) => row[4]);
      targets.push({ u: bin.u, v: bin.v, a: items[0], items });
      bin.rows = items.map((a) => a.row ?? [noteGroup]);
    }

    paintPoints(g, /** @type {Parameters<typeof paintPoints>[1]} */ (bins), styles);
  }

  // The selected destination never writes to Live or changes route progress.
  /**
   * @param {Focus} p
   * @param {boolean} [fromMini]
   */
  function teleport(p, fromMini = false) {
    const previousYaw = yaw;
    // A visible ledge can have another floor far below it.
    const ground = nav.ground(p.x, p.z, p.y, fromMini ? Infinity : 1.5);
    const target = { ...p, y: ground ?? p.y };
    if (mode === 'Walk') {
      visit(target);
      yaw = previousYaw;
      autoFace = false;
    } else if (mode === 'Orbit') {
      foot = [p.x, target.y, p.z];
      focusPoint = target;
    } else if (fromMini || pitch > -0.32 || foot[1] - target.y < 2) {
      foot = [p.x, fromMini ? foot[1] : target.y, p.z];
      focusPoint = null;
    } else {
      // Keep the current angle and altitude, centring the picked floor point.
      const offset = flyDelta(yaw, pitch, 0, -1, 0, (foot[1] + 1.53 - target.y) / -Math.sin(pitch));
      foot = [p.x + offset[0], foot[1], p.z + offset[2]];
      focusPoint = target;
    }

    options(false);
    schedule();
  }

  /**
   * @param {number} x
   * @param {number} y
   */
  function tap(x, y) {
    if (!world) return;
    const hitLabel = closestBadge(targets, x, y, 18);
    const marker = (
      hitLabel ??
      shapes.find((t) =>
        g.isPointInPath(
          t.shape,
          (x * labels.width) / canvas.clientWidth,
          (y * labels.height) / canvas.clientHeight,
        ),
      )
    )?.a;
    if (marker) {
      select(marker, hitLabel?.items);

      return;
    }

    const hit = world.inspect((2 * x) / canvas.clientWidth - 1, 1 - (2 * y) / canvas.clientHeight);
    if (!hit) return;
    const container = hit.id == null ? undefined : byId.get(hit.id);
    if (container) select(container);
    else teleport(position(hit.point));
  }

  function reset() {
    keys.clear();
    touches.clear();
    stickX = stickZ = lift = 0;
    stickHandle.style.transform = '';
  }

  on(window, 'blur', reset);
  on(document, 'visibilitychange', reset);
  on(d, 'keydown', (e) => {
    if (/** @type {HTMLElement} */ (e.target).matches('input') || e.altKey || e.metaKey || e.ctrlKey)
      return;
    if (e.code === 'KeyL' && !e.repeat) {
      lock();

      return;
    }

    if (e.code === 'Space' && e.target !== canvas) return;
    if (/^(Space|Key[WASDEQ]|Arrow(Up|Down|Left|Right)|Shift(Left|Right))$/.test(e.code)) {
      e.preventDefault();
      keys.add(e.code);
      schedule(true);
    }
  });
  on(d, 'keyup', (e) => keys.delete(e.code));
  on(canvas, 'contextmenu', (e) => e.preventDefault());
  on(
    canvas,
    'wheel',
    (e) => {
      e.preventDefault();
      if (mode !== 'Walk') dolly(clamp((e.deltaY * (e.deltaMode ? 16 : 1)) / 520, -0.45, 0.45), e);
      else if (world)
        foot = world.step(
          foot,
          nav.advance(
            foot,
            -Math.sign(e.deltaY) * 0.52 * Math.sin(yaw),
            Math.sign(e.deltaY) * 0.52 * Math.cos(yaw),
          ),
        );
      autoFace = false;
      schedule(true);
    },
    { passive: false },
  );
  on(canvas, 'pointerdown', (e) => {
    if (document.pointerLockElement === canvas) {
      if (e.button === 0) tap(canvas.clientWidth / 2, canvas.clientHeight / 2);

      return;
    }

    canvas.setPointerCapture(e.pointerId);
    canvas.focus();
    touches.set(e.pointerId, {
      x: e.clientX,
      y: e.clientY,
      drag: e.button !== 0 || !tools.hidden || !card.hidden,
    });
    if (touches.size > 1) for (const p of touches.values()) p.drag = true;
    options(false);
  });
  on(canvas, 'mousemove', (e) => {
    if (document.pointerLockElement !== canvas || !(e.movementX || e.movementY)) return;
    focusPoint = null;
    autoFace = false;
    yaw += e.movementX * 0.0026;
    pitch -= e.movementY * 0.0026;
    schedule(true);
  });
  on(canvas, 'pointermove', (e) => {
    const a = touches.get(e.pointerId);
    if (!a) return;
    const dx = e.clientX - a.x,
      dy = e.clientY - a.y;
    if (!a.drag && Math.hypot(dx, dy) < 4) return;
    a.drag = true;
    focusPoint = null;
    autoFace = false;
    const b = [...touches.values()].find((t) => a !== t);
    if (b) {
      const delta = Math.hypot(b.x - a.x, b.y - a.y) - Math.hypot(b.x - e.clientX, b.y - e.clientY);
      dolly(clamp(delta * 0.006, -0.45, 0.45));
    }

    if (mode === 'Orbit' && (b || e.buttons === 2 || e.shiftKey)) {
      const s = ((zoom * 1.35) / canvas.clientHeight) * (b ? 0.5 : 1);
      foot[0] -= (dx * Math.cos(yaw) - dy * Math.sin(yaw)) * s;
      foot[2] -= (dx * Math.sin(yaw) + dy * Math.cos(yaw)) * s;
    } else if (!b) {
      yaw += dx * 0.005;
      pitch -= dy * 0.005;
    }

    a.x = e.clientX;
    a.y = e.clientY;
    schedule(true);
  });
  on(canvas, 'pointercancel', (e) => touches.delete(e.pointerId));
  on(canvas, 'pointerup', (e) => {
    const a = touches.get(e.pointerId);
    touches.delete(e.pointerId);
    if (!a) return;
    if (a.drag || e.button !== 0 || Math.hypot(e.clientX - a.x, e.clientY - a.y) >= 4) return;
    const box = canvas.getBoundingClientRect();
    tap(e.clientX - box.left, e.clientY - box.top);
  });

  /** @param {PointerEvent} e */
  function stick(e) {
    const box = pad.getBoundingClientRect();
    const x = e.clientX - box.left - box.width / 2,
      y = e.clientY - box.top - box.height / 2;
    const scale = Math.max(box.width * 0.31, Math.hypot(x, y));
    stickX = x / scale;
    stickZ = y / scale;
    stickHandle.style.transform = 'translate(' + stickX * 30 + 'px,' + stickZ * 30 + 'px)';
    schedule(true);
  }

  on(pad, 'pointerdown', (e) => {
    pad.setPointerCapture(e.pointerId);
    stick(e);
  });
  on(pad, 'pointermove', (e) => {
    if (pad.hasPointerCapture(e.pointerId)) stick(e);
  });
  on(pad, 'lostpointercapture', () => {
    stickX = stickZ = 0;
    stickHandle.style.transform = '';
  });
  for (const [id, n] of /** @type {[string, number][]} */ ([
    ['exUp', 1],
    ['exDown', -1],
  ])) {
    on($(id), 'pointerdown', (e) => {
      $(id).setPointerCapture(e.pointerId);
      lift = n;
      schedule(true);
    });
    on($(id), 'lostpointercapture', () => {
      lift = 0;
    });
  }

  click('exLock', () => {
    options(false);
    lock();
  });
  click('exSpeed', () => {
    speedFactor = speedFactor === 1 ? 3 : speedFactor === 3 ? 0.35 : 1;
    speedLabel.textContent = speedFactor + '×';
    canvas.focus();
  });
  click('exOptions', () => options(!!tools.hidden));
  click('exHide', () => options(false));
  click('exLamp', () => {
    $('exLamp').setAttribute(
      'aria-pressed',
      String($('exLamp').getAttribute('aria-pressed') !== 'true'),
    );
    schedule();
  });
  click('exOriginal', () => world?.setSourceOnly($('exOriginal').checked));
  click('exNext', () => {
    if (pile.length < 2) return;
    const index = (itemIndex + 1) % pile.length;
    select(pile[index], pile, index);
  });
  click('exSlice', () => {
    $('exHeight').disabled = !$('exSlice').checked;
    schedule();
  });
  on($('exHeight'), 'input', () => schedule());
  click('exStick', () => {
    pad.hidden = !$('exStick').checked;
    $('exLift').hidden = mode === 'Walk' || (mode === 'Orbit' && pad.hidden);
  });
  click('exMini', (e) => {
    if (!e.detail) {
      canvas.focus();

      return;
    }

    const { left, top, width, height } = /** @type {HTMLCanvasElement} */ (
      $('exMini').firstElementChild
    ).getBoundingClientRect();
    const target = miniTarget(foot, (e.clientX - left) / width, (e.clientY - top) / height);
    if (target) teleport(target, true);
  });
  click('exPlan', () => exit('plan'));
  click('exVisit', () => selected && visit(selected));
  click('exLocate', () => exit('plan'));
  click('exDismiss', () => options(false));
  click('exGoal', () => visit(goal));
  click('exHome', () => visit(origin));
  click('exHero', () => visit(hero() || goal));
  for (const m of /** @type {Mode[]} */ (['Walk', 'Fly', 'Orbit'])) click('ex' + m, () => setMode(m));

  /** @param {View} [view] */
  function exit(view) {
    d.close();
    const p = focusPoint || position(foot);
    if (!$('relief').open) return;
    if (
      !card.hidden &&
      selected &&
      ($('exPins').checked || view === 'plan') &&
      (!selected.row || activeRows.has(selected.row) || (allowWaypoint && !isLiveGroup(selected.group)))
    ) {
      const { x, y, z, row, group, title, id, step, note, hero } = selected;
      back({ u: x, v: z, h: y, row, group, title, id, step, note, hero }, view);

      return;
    }

    back(
      focusPoint === origin &&
        start &&
        (allowWaypoint || !start.row || activeRows.has(start.row)) &&
        $('exPins').checked
        ? start
        : { u: p.x, h: nav.snap(p.x, p.z, p.y)?.[1] ?? p.y, v: p.z },
      view,
    );
  }

  click('exExit', () => exit('relief'));
  on(d, 'cancel', (e) => {
    e.preventDefault();
    if (document.pointerLockElement === canvas) {
      unlock();

      return;
    }

    if (!tools.hidden || !card.hidden) options(false);
    else exit();
  });
  on(labels, 'atlas-stats', () => schedule());
  const observer = new ResizeObserver(() => schedule());
  observer.observe(canvas);
  on(window, 'atlas-position', () => {
    if (!card.hidden && selected) {
      if (selected.hero) selected = hero();
      if (selected) updateCard(selected);
      else card.hidden = true;
    }

    schedule();
  });
  on(d, 'close', () => {
    unlock();
    d.classList.remove('locked');
    ctrl.abort();
    cancelAnimationFrame(pending);
    observer.disconnect();
    world?.dispose();
    canvas.width = labels.width = 1;
  });
  on(canvas, 'webglcontextlost', (e) => {
    e.preventDefault();
    showStatus('unsupported');
  });
  $('exModelStatus').hidden = true;
  $('exOriginalRow').hidden = true;
  $('exOriginal').checked = false;
  $('exStick').checked = navigator.maxTouchPoints > 0 || matchMedia('(pointer:coarse)').matches;
  pad.hidden = !$('exStick').checked;
  $('exSlice').checked = false;
  $('exHeight').disabled = true;
  $('exHeight').value = '3';
  const tierName = $('tier').selectedOptions[0].textContent;
  $('exName').textContent = tierName;
  $('exGoal').hidden = !showGoal;
  /** @type {HTMLElement} */ ($('exGoal').querySelector('span')).textContent = goal.title;
  $('exGoal').title = tr('Go to current objective') + ' · ' + goal.title;
  $('exGoal').setAttribute('aria-label', $('exGoal').title);
  showStatus('loading');
  d.showModal();
  speedLabel.textContent = '1×';
  $('exWalk').disabled = !nav.walkable;
  setMode('Fly');
  visit(origin);
  if (start?.row && !atlasState.veil) {
    // Carry the selected inventory into the camera, including a matched Live box.
    const target = start.group === 7 && start.id != null ? byId.get(start.id) : null;
    if (target?.group === containerLoot) select(target);
    else if (isLiveGroup(start.group) || (start.group === 7 && start.row[10]?.hint))
      select(markerFor(start.row));
  }

  try {
    const { dungeon } = await import('./dungeon.js');
    if (ctrl.signal.aborted) return;
    // Only show conditional containers when inspected or actually observed.
    const modelIds = new Set(models.map((row) => row[0]));
    if (!atlasState.veil) {
      if (start?.group === 7 && typeof start.id === 'number') modelIds.add(start.id);
      for (const [id, p] of byId)
        if (p.group === containerLoot && typeof id === 'number') modelIds.add(id);
    }

    world = dungeon(
      canvas,
      tier + 1,
      model,
      () => schedule(),
      showStatus,
      nav.ground,
      models,
      modelIds,
    );
    await world.start();
    if (ctrl.signal.aborted) return;
    const status = $('exModelStatus');
    status.hidden = !models.length;
    status.textContent =
      world.modelCount === null
        ? tr('Containers · reconstructed')
        : world.modelCount < 0
          ? tr('Container models could not be loaded.')
          : tr('Game containers') + ' · ' + world.modelCount + ' / ' + modelIds.size;
    if (world.worldStatus) {
      status.hidden = false;
      status.textContent +=
        ' · ' + (world.worldStatus > 0 ? tr('Game environment') : tr('Environment pack unavailable'));
    }

    $('exOriginalRow').hidden = !world.precise || !!world.worldStatus;
    ready = true;
  } catch (e) {
    showStatus(e instanceof Error && e.message === 'WebGL 2' ? 'unsupported' : 'error');
  }
}
