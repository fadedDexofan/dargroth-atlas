import { entry, required } from './entry.js';
import type { Bin, Marker as InteriorsMarker } from './interiors.js';
import type { Pixel } from './comparison.js';
import type { Container } from './containers.js';
import type { dungeon } from './dungeon.js';
import type { Inventory } from './art.js';
import type { Terrain } from './foundations.js';
import type { Position, Marker, Vec, Query } from './interactions.js';
import type { Row } from './map-layers.js';
import type { Point as MapPoint } from './relief.js';
import { mountLiveHud } from './live-hud.js';
import { probeFrame, recordFrame } from './frame-stats.js';
import { closestBadge, markerSummary, placeLabel, selectionRing } from './comparison.js';
import { decorate, pointKeys, describe } from './art.js';
import { $, atlasState, key } from './ui.js';
import { translate as tr, compass } from './language.js';
import { outlinesPath, planDetails, paintContours } from './contours.js';
import { chamber } from './containers.js';
import {
  suspended,
  containers,
  contours,
  surveys,
  groups,
  routes,
  pointInfo,
  interactionIndex,
  linkedPoints,
} from './catalog.js';
import { markerFlag, isLiveGroup, containerLoot, liveCreatures } from './map-layers.js';
import { walkTarget, attachGeometry, linkButtons, markerQuery, outline, projectedMarkers } from './interactions.js';
import { layoutScene, paintPoints } from './interiors.js';
import { visible, detailZoom } from './markers.js';
import { finished } from './storage.js';
import { orbitFit, sceneScale, flyDelta, miniTarget, miniSpan } from './spectator.js';
import { navigation } from './walk.js';

type Frame = ReturnType<typeof chamber>;
type Focus = Marker & { row?: Row; frame?: Frame };
type Pin = Focus & {
  title: string;
  color: string;
  text: string;
  step?: number;
  hero?: boolean;
  note?: boolean;
  flag?: string;
  hint?: string;
  stock?: Inventory;
  anchor?: Position;
} & ({ group: number; boxes: Vec[][] } | { boxes?: undefined });
type Target = { u: number; v: number; a: Pin; items?: Pin[] };
type Mode = 'Fly' | 'Walk' | 'Orbit';
type View = 'relief' | 'plan';

// Opening views face the camp and letters from inside their rooms.
// Use route keys because players can reorder the steps and change languages.
const openingAngles = new Map([
  ['camp', (-13 * Math.PI) / 16],
  ['sedrick', (7 * Math.PI) / 8],
  ['architect-letter', (13 * Math.PI) / 16],
  ['rubble', Math.PI / 8],
]);

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

const metres = (n: number) => n.toFixed(1) + tr(' m');

const distance = (p: Position, q: Position) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);

const position = ([x, y, z]: Vec): Focus => ({ x, y, z });

function translateFoot(foot: Vec, delta: Vec) {
  foot[0] += delta[0];
  foot[1] += delta[1];
  foot[2] += delta[2];
}

function minimap(
  model: Terrain,
  tier: number,
): (p: Position, yaw: number, points: (Position & { color: string })[]) => void {
  const map = document.createElement('canvas');
  map.width = map.height = 1920;
  const c = map.getContext('2d') as CanvasRenderingContext2D;
  c.setTransform(4, 0, 0, 4, 200, 200);
  c.beginPath();
  for (let j = 0; j < model.faces.length && required(model.faces[j]) * 3 < model.floorCount; j += 4) {
    for (let i = 0; i < 3; i++) {
      const k = required(model.faces[j + i]) * 3;
      const x = required(model.xyz[k]),
        z = required(model.xyz[k + 1]);
      if (!i) c.moveTo(x, z);
      else c.lineTo(x, z);
    }

    c.closePath();
  }

  c.fillStyle = '#556967';
  c.fill();
  paintContours(c, planDetails(tier + 1, entry(contours, tier)), 4, true);
  const walls = outlinesPath(entry(surveys, tier).walls);
  c.fillStyle = '#142325';
  c.fill(walls, 'evenodd');
  c.strokeStyle = '#acaaa0';
  c.lineWidth = 0.14;
  c.stroke(walls);
  const g = ($('exMini').firstElementChild as HTMLCanvasElement).getContext('2d') as CanvasRenderingContext2D;

  return (p, yaw, points) => {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#0d1b20';
    g.fillRect(0, 0, 276, 276);
    g.translate(138, 138);
    const span = miniSpan * 4;
    g.drawImage(map, 200 + p.x * 4 - span / 2, 200 + p.z * 4 - span / 2, span, span, -138, -138, 276, 276);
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

// The same dialog and canvases are reused across tiers. A native close
// event can arrive after another camera has already opened.
let releaseCamera: (() => void) | undefined;

export async function explore(
  tier: number,
  model: Terrain,
  start: MapPoint | null,
  heights: number[],
  back: (point: MapPoint, view?: View) => void,
) {
  releaseCamera?.();
  const d = $('explorer'),
    canvas = $('exScene'),
    labels = $('exLabels'),
    g = labels.getContext('2d') as CanvasRenderingContext2D;
  const tools = $('exTools'),
    card = $('exCard'),
    note = $('exStatus'),
    pad = $('exPad'),
    stickHandle = pad.firstElementChild as HTMLElement,
    speedLabel = $('exSpeed').querySelector('strong') as HTMLElement;
  const ctrl = new AbortController();

  const on = <K extends string>(
    el: EventTarget,
    name: K,
    fn: (event: K extends keyof WindowEventMap ? WindowEventMap[K] : Event) => void,
    opts: AddEventListenerOptions = {},
  ) => el.addEventListener(name, fn as EventListener, { ...opts, signal: ctrl.signal });

  const click = (id: string, fn: (event: MouseEvent) => void) => on($(id), 'click', fn);

  const keys: Set<string> = new Set(),
    touches: Map<number, { x: number; y: number; drag: boolean }> = new Map();
  let pending = 0,
    movingUntil = 0,
    motionTime: number | null = null,
    world: ReturnType<typeof dungeon>,
    selected: Pin | undefined | null,
    foot: Vec,
    eye: Vec,
    yaw: number,
    pitch: number,
    mode: Mode = 'Fly',
    focusPoint: Focus | null,
    speedFactor = 1,
    zoom = 11;
  let stickX = 0,
    stickZ = 0,
    lift = 0,
    autoFace = true,
    targets: Target[] = [],
    findView = false,
    ready = false,
    failed = false;
  const nav = navigation(model),
    mini = minimap(model, tier);
  const anchors = entry(suspended, tier);
  function suspension(id: number | string | null, x: number, z: number) {
    const y = id == null ? undefined : anchors.get(id);
    return y === undefined ? {} : { anchor: { x, y, z } };
  }
  const objectives = entry(routes, tier).map(([x, z, title, , hint, id], step) => ({
    ...suspension(id, x, z),
    x,
    z,
    y: entry(heights, step),
    title,
    hint: atlasState.veil ? '' : hint,
    step,
    color: finished(key(step)) ? '#95dbbf' : '#ffd28c',
    text: String(step + 1),
  }));
  const goal = objectives[atlasState.step] ?? entry(objectives, 0);
  const showGoal = $('number').checked && !$('heightFilter').selectedIndex;
  const steps = objectives.filter((a) => showGoal && (!atlasState.veil || a === goal || finished(key(a.step))));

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

  const models: Container[] = atlasState.veil ? [] : entry(containers, tier);

  const frames: ReadonlyMap<Row[9] | undefined, Frame> = new Map(models.map((row) => [row[0], chamber(row)]));

  const byId: Map<Row[9], Pin> = new Map();

  const points: Pin[] = [];

  const activeRows: Set<Row> = new Set();

  let query: Query<Pin>;

  let allowWaypoint = true;
  // The camera can display a Live reading for a scene chest without
  // changing the identity of the player's original guide destination.
  let returnPoint: MapPoint | null = null;
  const profile = atlasState.profile;
  const index = entry(interactionIndex, tier);

  function markerFor(row: Row): Pin {
    const [group, x, z, y, title, , , , , id, meta] = row;
    const [, color, text] = entry(groups, group);
    const key = group === 7 ? id : meta?.containerId;

    return attachGeometry(
      { ...suspension(id, x, z), x, z, y, title, group, id, color, text, row, frame: frames.get(key) ?? null },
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

  let shapes: { a: Pin; shape: Path2D }[] = [];

  let pile: Pin[] = [],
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
      if (returnPoint?.group === 7 && update?.row?.[10]?.containerId !== returnPoint.id) returnPoint = null;
      if (!card.hidden && update) updateCard(update);
      else if (!update) card.hidden = true;
      selected = update;
    }

    schedule();
  });

  const origin: Focus = start
    ? {
        x: start.u,
        y: start.h,
        z: start.v,
        frame: frames.get(start.group === 7 ? start.id : start.row?.[10]?.containerId) ?? null,
      }
    : goal;

  // Orbit lifts the view above the floor. A close-up cancels that lift to
  // centre the model. Keep the real height even when turning clears focusPoint.
  const orbitLift = 0.7;
  let framedY: number | undefined;
  function aim(p: Focus) {
    const frame = $('exOriginal').checked ? null : p.frame;
    framedY = frame?.y;

    return frame ? { x: frame.x, y: frame.y - orbitLift, z: frame.z } : p;
  }

  type SceneStatus = 'ready' | 'loading' | 'missing' | 'unsupported' | 'error';
  let state: SceneStatus = 'loading';
  let previewing = false;
  function statusMessage() {
    if (previewing)
      return world.overviewUnavailable
        ? tr('Showing the floor plan. Reopen 3D to retry.')
        : tr('Floor plan · Loading 3D…');
    switch (state) {
      case 'ready':
        return '';
      case 'loading':
        return tr('Loading rooms…');
      case 'missing':
        return tr('Some rooms are unavailable. Check your connection and reopen the scene.');
      case 'unsupported':
        return tr('3D requires WebGL 2 and gzip support. You can still use 2.5D.');
      case 'error':
        return tr('Could not load the scene. Check your connection and try again.');
    }
  }

  function updateStatus() {
    const message = statusMessage();
    // Repeated tile uploads must not repeat the same screen-reader announcement.
    if (note.textContent !== message) note.textContent = message;
    note.classList.toggle('preview', previewing);
    note.hidden = !message;
  }

  function showStatus(phase: SceneStatus) {
    if (ctrl.signal.aborted || failed) return;
    // The last upload can finish inside draw(), after the heading check.
    if (phase === 'ready' && d.dataset.state !== phase && autoFace && mode === 'Walk') schedule();
    state = phase;
    d.dataset.state = phase;
    if (phase === 'unsupported' || phase === 'error' || phase === 'ready') previewing = false;
    updateStatus();
    if (phase === 'unsupported' || phase === 'error') {
      // Late room uploads cannot restore a failed renderer. Reopening the
      // camera creates a fresh session and retries with the same selection.
      failed = true;
      reset();
      unlock();
      if (d.contains(document.activeElement)) $('exExit').focus({ preventScroll: true });
    }
  }

  function schedule(moving = false) {
    if (!d.open || ctrl.signal.aborted) return;
    // Movement affects the upload budget only. No deferred redraw on release.
    if (moving) movingUntil = performance.now() + 170;
    if (!pending) pending = requestAnimationFrame(frame);
  }

  function options(open: boolean, keepFocus = false) {
    if (!card.hidden || tools.hidden === open) schedule();
    const fromPanel = tools.contains(document.activeElement);
    tools.hidden = !open;
    $('exOptions').setAttribute('aria-expanded', String(open));
    card.hidden = true;
    if (open) {
      unlock();
      reset();
      tools.scrollTop = 0;
      $('exHide').focus({ preventScroll: true });
    } else if (failed) $('exExit').focus();
    else if (fromPanel) $('exOptions').focus({ preventScroll: true });
    else if (!keepFocus) canvas.focus();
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
    if (mode === 'Orbit') return tr('Click the floor to move · Scroll to zoom');
    const motion = mode === 'Fly' ? tr('WASD · E/Q height · Shift boost') : tr('Drag to look around · WASD to move');
    return $('exLock').hidden || matchMedia('(pointer: coarse)').matches
      ? motion
      : motion + ' · ' + tr('L to capture mouse');
  }

  let fitWhenLoaded = false;
  function displayedRange() {
    return world?.hasOverview ? zoom : Math.min(zoom, 30);
  }
  function cancelPendingFit() {
    fitWhenLoaded = false;
    zoom = displayedRange();
  }
  function fitOrbit() {
    return orbitFit(
      model,
      yaw,
      pitch,
      foot[1] + orbitLift,
      canvas.clientWidth / Math.max(1, canvas.clientHeight),
      world?.overviewFloors,
    );
  }

  function orbitTarget(): Focus {
    if (focusPoint) return focusPoint;
    const center = eye && world?.pick(0, 0);
    if (center || mode !== 'Fly' || !eye || eye[1] < 16) return position(center || foot);

    // A shallow view from above can point past the tier. Look lower in the
    // frame before falling back to a floor near the camera.
    const surface = world?.pick(0, -0.4) ?? world?.pick(0, -0.7) ?? nav.snap(foot[0], foot[2]);
    return surface ? position(surface) : goal;
  }

  function staticSelection() {
    return selected && !selected.hero && !isLiveGroup(selected.group) && profile === atlasState.profile
      ? selected
      : null;
  }

  function walkFloor(p: Focus) {
    const at = walkTarget(p, p === origin ? start?.row : p.row, index);
    return nav.snap(at.x, at.z, at.y);
  }

  function setMode(next: Mode) {
    fitWhenLoaded = false;
    if (mode !== next) {
      reset();
      // The open card may show a different member of a cluster than the last camera target.
      const choice = card.hidden ? null : staticSelection();
      if (next === 'Walk') {
        const p = choice || focusPoint || position(foot);
        const floor = walkFloor(p);
        if (!floor) return;
        if (choice) focusPoint = choice;
        foot = floor;
        pitch = -0.12;
        yaw = nav.heading(foot);
        autoFace = true;
      } else if (next === 'Orbit') {
        unlock();
        if (choice) focusPoint = choice;
        const target = orbitTarget();
        const at = aim(target);
        foot = [at.x, at.y, at.z];
        pitch = target.frame ? -0.57 : -0.82;
        zoom = target.frame?.range ?? 11;
      } else if (mode === 'Orbit' && eye) {
        if (zoom > 25) {
          // Fly starts facing the orbit target, within the room streaming radius.
          translateFoot(foot, flyDelta(yaw, pitch, 0, -1, 0, 14));
          foot[1] -= 0.83;
        } else foot = [eye[0], eye[1] - 1.53, eye[2]];
      }
    }

    mode = next;
    for (const name of ['Walk', 'Fly', 'Orbit']) $('ex' + name).setAttribute('aria-pressed', String(name === mode));
    $('exLift').hidden = mode === 'Walk' || (mode === 'Orbit' && pad.hidden);
    $('exLock').hidden = !canvas.requestPointerLock || mode === 'Orbit';
    $('exSpeed').hidden = mode !== 'Fly';
    $('exTip').textContent = tip();
    options(false);
    schedule();
  }

  function visit(p: Focus, keepFocus = false) {
    fitWhenLoaded = false;
    const floor = mode === 'Walk' ? walkFloor(p) : null;
    if (mode === 'Walk' && !floor) return;
    focusPoint = p;
    findView = !!p.frame && mode !== 'Walk' && !$('exOriginal').checked;
    const at = aim(p);
    zoom = p.frame?.range ?? 11;
    pitch = mode === 'Walk' ? -0.12 : p.frame ? -0.57 : -0.88;
    foot = floor ?? [at.x, at.y, at.z];
    yaw = mode === 'Walk' ? nav.heading(foot) : (p.frame?.yaw ?? 0.32);
    if (mode === 'Fly') {
      if (!start && p === goal && showGoal) {
        const angle = openingAngles.get(entry(entry(routes, tier), goal.step)[6]);
        if (angle !== undefined) {
          yaw = angle;
          pitch = -1.05;
          zoom = 8;
        }
      }
      const offset = flyDelta(yaw, pitch, 0, -1, 0, zoom);
      translateFoot(foot, offset);
      foot[1] -= 0.83;
    }

    autoFace = mode === 'Walk';
    options(false, keepFocus);
    schedule();
  }

  function dolly(delta: number, event?: WheelEvent) {
    focusPoint = null;
    if (mode === 'Orbit') {
      // Keep a container close-up until the user zooms back out to the room.
      if (delta < 0) cancelPendingFit();
      const requested = Math.min(world?.overviewUnavailable ? 30 : 980, zoom * Math.exp(delta));
      const fit = delta > 0 && requested > 60 ? fitOrbit() : null;
      const next = clamp(requested, zoom < 3 ? 1.4 : 3, fit ? Math.min(980, fit.distance) : 980);
      fitWhenLoaded = !!fit && next >= fit.distance && !world?.hasOverview;
      if (event && world && next !== zoom && (world.hasOverview || zoom < 30)) {
        const box = canvas.getBoundingClientRect();
        const at = world.pick(
          (2 * (event.clientX - box.left)) / box.width - 1,
          1 - (2 * (event.clientY - box.top)) / box.height,
        );
        if (at) {
          const scale = 1 - (world.hasOverview ? next : Math.min(next, 30)) / zoom;
          foot[0] += (at[0] - foot[0]) * scale;
          foot[2] += (at[2] - foot[2]) * scale;
        }
      }

      // Keep cursor anchoring inside a room. At the end of the outward
      // gesture, ease the whole floor into view even from a corner.
      if (fit && next > 60 && world?.hasOverview) {
        // Wheel and pinch deltas are logarithmic, so spend equal parts of
        // the gesture centring the tier instead of snapping on the last tick.
        const from = Math.max(60, zoom);
        const part = next >= fit.distance ? 1 : Math.log(next / from) / Math.log(fit.distance / from);
        foot[0] += (fit.x - foot[0]) * part;
        foot[2] += (fit.z - foot[2]) * part;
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
      translateFoot(foot, v);
    }
  }

  function setPile(items: Pin[], index: number) {
    pile = items;
    itemIndex = index;
    const next = $('exNext');
    next.hidden = pile.length < 2;
    next.textContent = next.hidden ? '' : index + 1 + ' / ' + pile.length + ' ›';
  }

  function select(p: Pin, items: Pin[] = [], index: number = 0) {
    setPile(items, index);
    unlock();
    if (returnPoint?.group === 7) returnPoint = null;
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
  let artSignature: string | undefined;

  function updateCard(p: Pin) {
    const title = p.title || tr('Map point');
    const heading = card.querySelector('b') as HTMLElement;
    const { hint, flag, stock } = p.row ? pointInfo(tier, p.row, atlasState.veil) : p;
    const sprites = atlasState.veil ? [] : pointKeys(p.row);
    const signature = sprites.join('\0');
    if (heading.textContent !== title || artSignature !== signature) {
      heading.textContent = title;
      decorate(heading, sprites);
      artSignature = signature;
    }

    const body = card.querySelector('p') as HTMLParagraphElement;
    describe(body, hint || '', stock);
    body.hidden = !hint && !stock;
    const text = markerSummary(
      p,
      tier,
      atlasState.live,
      p.note ? tr('Custom marker') : p.group == null ? undefined : groups[p.group]?.[0],
      markerFlag(p.row, flag, atlasState.veil),
      tr,
    );
    if ($('exMeta').textContent !== text) $('exMeta').textContent = text;
  }

  // Only integrate time with an active input. The previous draw can be
  // seconds old. A frame timestamp may also precede its input event.
  function startMotion() {
    motionTime ??= performance.now();
    schedule(true);
  }

  function advanceMotion(now: number) {
    if (motionTime === null || !world) return false;
    const dt = clamp((now - motionTime) / 1000, 0, 0.09);
    motionTime = Math.max(motionTime, now);
    return move(dt);
  }

  function move(dt: number) {
    const k = (code: string) => Number(keys.has(code));
    const side = k('KeyD') - k('KeyA') + stickX,
      forward = k('KeyW') - k('KeyS') - stickZ;
    const rise = mode === 'Walk' ? 0 : Math.max(k('KeyE'), k('Space')) - k('KeyQ') + lift;
    const turn = k('ArrowRight') - k('ArrowLeft'),
      tilt = k('ArrowUp') - k('ArrowDown');
    if (!(side || forward || rise || turn || tilt)) return false;
    focusPoint = null;
    autoFace = false;
    card.hidden = true;
    if (mode === 'Orbit' && (side || forward)) cancelPendingFit();
    yaw += turn * dt * 1.9;
    pitch += tilt * dt * 1.4;
    const speed =
      mode === 'Walk'
        ? 2.9
        : mode === 'Orbit'
          ? displayedRange() * 0.68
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
      translateFoot(foot, velocity);

      return true;
    }

    const amount = (speed * dt * (k('ShiftLeft') || k('ShiftRight') ? 2 : 1)) / Math.max(1, Math.hypot(side, forward));
    const dx = amount * (Math.cos(yaw) * side + Math.sin(yaw) * forward);
    const dz = amount * (Math.sin(yaw) * side - Math.cos(yaw) * forward);
    if (mode === 'Walk') foot = world.step(foot, nav.advance(foot, dx, dz));
    else {
      foot[0] += dx;
      foot[2] += dz;
      if (rise) dolly(-rise * dt * 1.5);
    }

    return true;
  }

  // Above the highest point of all four tiers, shared by drawing and picking.
  const uncut = 70;
  let displayedCut = uncut;
  let manualCut = 3;
  function automaticCut() {
    if (mode === 'Orbit') return foot[1] + 2.15;
    if (mode !== 'Fly' || eye[1] <= 4) return uncut;
    // Once the overhead lighting has fully faded in, keep the same roof
    // section while turning towards the horizon.
    if (eye[1] < 16 && pitch >= -0.25) return uncut;
    return Math.max(2.8, Math.min(eye[1] - 0.4, (focusPoint?.y ?? 0) + 2.8));
  }

  function frame(now: number) {
    pending = 0;
    if (failed || !world || !d.open) return;
    if (autoFace && ready && d.dataset.state === 'ready' && mode === 'Walk') {
      yaw = world.face([foot[0], foot[1] + 1.53, foot[2]], yaw);
      autoFace = false;
    }

    if (advanceMotion(now)) schedule(true);
    else motionTime = null;

    const orbit = mode === 'Orbit';
    // Releasing the waypoint during a drag must not change the camera distance.
    if (orbit && fitWhenLoaded && (world.hasOverview || world.overviewUnavailable)) {
      fitWhenLoaded = false;
      if (world.hasOverview) {
        const fit = fitOrbit();
        foot[0] = fit.x;
        foot[2] = fit.z;
        zoom = fit.distance;
      }
    }
    zoom = clamp(zoom, 1.4, world.overviewUnavailable ? 30 : 980);
    pitch = orbit ? clamp(pitch, -1.54, -0.16) : clamp(pitch, -1.51, 1.51);
    if (mode !== 'Walk') {
      const margin = mode === 'Fly' ? Math.max(32, foot[1]) : 32;
      foot[0] = clamp(foot[0], -margin, 348 + margin);
      foot[2] = clamp(foot[2], -margin, 373 + margin);
      foot[1] = clamp(foot[1], -35, 30);
    }

    const [x, y, z] = foot;
    // Keep the last readable camera range until the distant mesh is ready.
    const range3D = displayedRange();
    eye = orbit
      ? [
          x - Math.sin(yaw) * range3D * Math.cos(pitch),
          y + orbitLift - range3D * Math.sin(pitch),
          z + Math.cos(yaw) * range3D * Math.cos(pitch),
        ]
      : [x, y + 1.53, z];
    const aerial = mode === 'Fly' && eye[1] > 4;
    const section = $('exSlice').value;
    const cut = section === 'manual' ? manualCut : section === 'off' ? uncut : automaticCut();
    displayedCut = cut;
    const level = cut !== uncut ? cut.toFixed(2) + tr(' m') : section === 'auto' ? tr('No cutoff') : '';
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
      range3D,
    );
    // A change of altitude can switch views without a network event.
    if (world.previewing !== previewing) {
      previewing = world.previewing;
      updateStatus();
    }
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
        ] satisfies [number, number, number][]) {
          const offset = flyDelta(yaw + turn, tilt, 0, -1, 0, zoom * scale);
          const next: Vec = [target.x + offset[0], target.y + offset[1], target.z + offset[2]];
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
    const landmark = start?.landmark && focusPoint === origin && card.hidden && !atlasState.veil;
    const name = world.simplified(x, z)
      ? tier + 1 + ' · ' + tr('Simplified geometry')
      : landmark
        ? landmarkName
        : tierName;
    if ($('exName').textContent !== name) $('exName').textContent = name;
    const height = mode === 'Fly' ? eye[1] : orbit ? (framedY ?? y) : y;
    const coords = [
      compass[((Math.round((yaw * 4) / Math.PI) % 8) + 8) % 8],
      'X ' + x.toFixed(1),
      'Z ' + z.toFixed(1),
      'Y ' + height.toFixed(1),
    ].join('  ');
    if ($('exCoords').value !== coords) $('exCoords').value = coords;
    const range = metres(distance(goal, p));
    const output = $('exGoal').querySelector('strong') as HTMLElement;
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
    // A named search destination stays selected even when the marker layer is off.
    const ring =
      landmark && origin.y <= cut && world.clear(eye, origin) ? world.project(origin.x, origin.y, origin.z) : null;
    if (!pins && !live) {
      if (ring) selectionRing(g, ...ring);
      return;
    }
    const showDetail = !orbit || sceneScale(h, range3D) >= detailZoom;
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
    const destination = !card.hidden && selected?.row ? selected : focusPoint === origin ? start : focusPoint;
    // A deliberate jump may target a layer that is currently hidden.
    if (allowWaypoint && destination?.row && !isLiveGroup(destination.group) && !activeRows.has(destination.row)) {
      waypoint = markerFor(destination.row);
    }

    const focused = (a: Pin) => a.group != null && a.group === destination?.group && a.id === destination.id;
    const original = $('exOriginal').checked;

    function projectPin(a: Pin) {
      const frame = !original && a.frame;
      const anchor = a.anchor;

      return frame
        ? world.project(frame.x, frame.y, frame.z)
        : anchor
          ? world.project(anchor.x, anchor.y, anchor.z)
          : world.project(
              a.x,
              a.y + (a.step != null ? 1.1 : a.group === 22 || a.group === liveCreatures ? 0.9 : 0.48),
              a.z,
            );
    }

    // Orbit already limits the query to the small area around its target.
    const projectedPins = pins && !orbit ? projectedMarkers(projectPin) : null;
    const use = pins
      ? query(p, orbit ? range3D * 1.65 : 120, cut, false, goal, destination, live, waypoint, projectedPins?.accept)
      : [live as Pin];
    const bounds = canvas.getBoundingClientRect();
    const controls: [number, number, number, number][] = [];
    // The scene canvas and its controls are direct children of .exView.
    for (const element of (canvas.parentElement as HTMLElement).children as HTMLCollectionOf<HTMLElement>) {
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

    const placed: Pixel[] = [];
    if (ring) placed.push(ring);

    const priority: { u: number; v: number; a: Pin; highlighted: boolean }[] = [];
    const projected: [number, number, number, number, Pin][] = [];
    for (const a of use) {
      const frame = !original && a.frame;
      const q = projectedPins ? projectedPins.pixels.get(a) : projectPin(a);
      if (!q) continue;
      const [x, center] = q;
      const y = frame ? Math.max(16, (world.project(frame.x, frame.top, frame.z)?.[1] ?? center) - 21) : center;

      const highlighted = focused(a);
      if (mode === 'Walk' && (a.group != null || a.note) && !highlighted && !world.clear(eye, frame || a)) continue;
      const shape =
        a.boxes && !frame && (highlighted || mode === 'Walk' || (distance(p, a) < 18 && world.clear(eye, a)))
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

      priority.push({ u, v, a, highlighted });
    }

    // Layout groups projected pins. After recording each hit target we only
    // need its map rows (or note group) for the shared badge painter.
    const bins: Bin<(typeof projected)[number] | InteriorsMarker>[] = layoutScene(
      projected,
      (x, y) => [x, y],
      w,
      h,
      placed,
      0,
      controls,
    );
    for (const bin of bins) {
      const items = (bin.rows as typeof projected).map((row) => row[4]);
      targets.push({ u: bin.u, v: bin.v, a: entry(items, 0), items });
      bin.rows = items.map((a) => a.row ?? [noteGroup]);
    }

    paintPoints(g, bins as Parameters<typeof paintPoints>[1], styles);
    // A later leader can end at the centre of the current step. Keep hit order intact.
    for (const { u, v, a, highlighted } of priority) {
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
    if (ring) selectionRing(g, ...ring);
  }

  // The selected destination never writes to Live or changes route progress.
  function teleport(p: Focus, fromMini: boolean = false) {
    cancelPendingFit();
    const previousYaw = yaw;
    // A visible ledge can have another floor far below it.
    const ground = nav.ground(p.x, p.z, p.y, fromMini ? Infinity : 1.5);
    const target = { ...p, y: ground ?? p.y };
    if (mode === 'Walk') {
      visit(target);
      yaw = previousYaw;
      autoFace = false;
    } else if (mode === 'Orbit') {
      framedY = undefined;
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

  function tap(x: number, y: number) {
    if (!world) return;
    const hitLabel = closestBadge(targets, x, y, 18);
    const marker = (
      hitLabel ??
      shapes.find((t) =>
        g.isPointInPath(t.shape, (x * labels.width) / canvas.clientWidth, (y * labels.height) / canvas.clientHeight),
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
    motionTime = null;
    keys.clear();
    touches.clear();
    stickX = stickZ = lift = 0;
    stickHandle.style.transform = '';
  }

  // A second modal (e.g. Help) receives keyup instead of the camera.
  on(document, 'focusin', (e) => {
    if (e.target instanceof Node && !d.contains(e.target)) reset();
  });
  on(window, 'blur', reset);
  on(document, 'visibilitychange', reset);
  on(d, 'keydown', (e) => {
    if (failed || (e.target as HTMLElement).matches('input, select') || e.altKey || e.metaKey || e.ctrlKey) return;
    if (e.code === 'KeyL' && !e.repeat) {
      void lock();

      return;
    }

    if (e.code === 'Space' && e.target !== canvas) return;
    if (/^(Space|Key[WASDEQ]|Arrow(Up|Down|Left|Right)|Shift(Left|Right))$/.test(e.code)) {
      e.preventDefault();
      if (keys.has(e.code) || e.repeat) return;
      if (mode === 'Walk' && /^(Space|Key[EQ])$/.test(e.code)) return;
      advanceMotion(performance.now());
      keys.add(e.code);
      startMotion();
    }
  });
  on(d, 'keyup', (e) => {
    if (!keys.has(e.code)) return;
    // Integrate short presses even when the release precedes the next frame.
    advanceMotion(performance.now());
    keys.delete(e.code);
    startMotion();
  });
  on(canvas, 'contextmenu', (e) => e.preventDefault());
  on(
    canvas,
    'wheel',
    (e) => {
      e.preventDefault();
      if (mode !== 'Walk') dolly(clamp((e.deltaY * (e.deltaMode ? 16 : 1)) / 520, -0.45, 0.45), e);
      else if (world) {
        const next = world.step(
          foot,
          nav.advance(foot, -Math.sign(e.deltaY) * 0.52 * Math.sin(yaw), Math.sign(e.deltaY) * 0.52 * Math.cos(yaw)),
        );
        if (next !== foot) {
          foot = next;
          focusPoint = null;
          card.hidden = true;
        }
      }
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
      if (!b) cancelPendingFit();
      const s = ((displayedRange() * 1.35) / canvas.clientHeight) * (b ? 0.5 : 1);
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

  function stick(e: PointerEvent) {
    const box = pad.getBoundingClientRect();
    const x = e.clientX - box.left - box.width / 2,
      y = e.clientY - box.top - box.height / 2;
    const scale = Math.max(box.width * 0.31, Math.hypot(x, y));
    stickX = x / scale;
    stickZ = y / scale;
    stickHandle.style.transform = 'translate(' + stickX * 30 + 'px,' + stickZ * 30 + 'px)';
    startMotion();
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
  for (const [id, n] of [
    ['exUp', 1],
    ['exDown', -1],
  ] satisfies [string, number][]) {
    on($(id), 'pointerdown', (e) => {
      $(id).setPointerCapture(e.pointerId);
      lift = n;
      startMotion();
    });
    on($(id), 'lostpointercapture', () => {
      lift = 0;
    });
  }

  click('exLock', () => {
    options(false);
    void lock();
  });
  click('exSpeed', () => {
    speedFactor = speedFactor === 1 ? 3 : speedFactor === 3 ? 0.35 : 1;
    speedLabel.textContent = speedFactor + '×';
  });
  click('exOptions', () => options(!!tools.hidden));
  click('exHide', () => options(false));
  click('exLamp', () => {
    $('exLamp').setAttribute('aria-pressed', String($('exLamp').getAttribute('aria-pressed') !== 'true'));
    schedule();
  });
  click('exOriginal', () => world?.setSourceOnly($('exOriginal').checked));
  click('exNext', () => {
    if (pile.length < 2) return;
    const index = (itemIndex + 1) % pile.length;
    select(entry(pile, index), pile, index);
  });
  on($('exSlice'), 'change', () => {
    const manual = $('exSlice').value === 'manual';
    // Keep the exact plane until the first slider movement. Range inputs round to a step.
    if (manual && displayedCut !== uncut) manualCut = displayedCut;
    $('exHeight').value = String(manualCut);
    $('exHeight').disabled = !manual;
    $('exHeight').hidden = !manual;
    schedule();
  });
  on($('exHeight'), 'input', () => {
    manualCut = $('exHeight').valueAsNumber;
    schedule();
  });
  click('exStick', () => {
    pad.hidden = !$('exStick').checked;
    $('exLift').hidden = mode === 'Walk' || (mode === 'Orbit' && pad.hidden);
  });
  click('exMini', (e) => {
    if (!e.detail) {
      canvas.focus();

      return;
    }

    const { left, top, width, height } = ($('exMini').firstElementChild as HTMLCanvasElement).getBoundingClientRect();
    const target = miniTarget(foot, (e.clientX - left) / width, (e.clientY - top) / height);
    if (target) teleport(target, true);
  });
  click('exPlan', () => exit('plan'));
  click('exVisit', () => selected && visit(selected));
  click('exLocate', () => exit('plan'));
  click('exDismiss', () => options(false));
  click('exGoal', () => visit(goal));
  click('exHome', () => visit(origin));
  for (const m of ['Walk', 'Fly', 'Orbit'] satisfies Mode[]) click('ex' + m, () => setMode(m));

  function exit(view?: View) {
    d.close();
    release();
    const p = focusPoint || position(foot);
    if (!$('relief').open) return;
    if (returnPoint?.group === 7 && profile !== atlasState.profile) returnPoint = null;
    if (returnPoint?.row && !allowWaypoint && !activeRows.has(returnPoint.row)) returnPoint = null;
    // Changing camera modes closes the card. A focused static marker still
    // carries its own identity and landing until the player moves away.
    const focused = selected === focusPoint && staticSelection();
    if (
      (!card.hidden || (focused && $('exPins').checked)) &&
      selected &&
      ($('exPins').checked || view === 'plan') &&
      (!selected.row || activeRows.has(selected.row) || (allowWaypoint && !isLiveGroup(selected.group)))
    ) {
      if (
        returnPoint?.group === 7 &&
        selected.group === containerLoot &&
        selected.row?.[10]?.containerId === returnPoint.id
      ) {
        back(returnPoint, view);

        return;
      }

      const { x, y, z, row, group, title, id, step, note, hero } = selected;
      const point: MapPoint = { u: x, v: z, h: y, title };
      if (row) point.row = row;
      if (group !== undefined) point.group = group;
      if (id !== undefined) point.id = id;
      if (step !== undefined) point.step = step;
      if (note !== undefined) point.note = note;
      if (hero !== undefined) point.hero = hero;
      back(point, view);

      return;
    }

    if (focusPoint === goal && showGoal && $('exPins').checked) {
      back({ u: goal.x, v: goal.z, h: goal.y, title: goal.title, step: goal.step }, view);

      return;
    }

    back(
      focusPoint === origin && returnPoint && (returnPoint.landmark || $('exPins').checked)
        ? returnPoint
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
  function release() {
    if (ctrl.signal.aborted) return;
    releaseCamera = undefined;
    unlock();
    d.classList.remove('locked');
    ctrl.abort();
    cancelAnimationFrame(pending);
    observer.disconnect();
    world?.dispose();
    canvas.width = labels.width = 1;
  }
  releaseCamera = release;
  on(d, 'close', () => {
    if (!d.open) release();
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
  $('exSlice').value = 'auto';
  $('exHeight').hidden = true;
  $('exHeight').disabled = true;
  $('exHeight').value = '3';
  const tierName = entry($('tier').selectedOptions, 0).textContent;
  const landmarkName = start?.landmark ? tier + 1 + ' · ' + start.title : tierName;
  $('exName').textContent = tierName;
  $('exGoal').hidden = !showGoal;
  ($('exGoal').querySelector('span') as HTMLElement).textContent = goal.title;
  $('exGoal').title = tr('Go to current objective') + ' · ' + goal.title;
  $('exGoal').setAttribute('aria-label', $('exGoal').title);
  showStatus('loading');
  d.showModal();
  mountLiveHud(
    'explorer',
    () => {
      const target = hero();
      if (target) visit(target, true);
    },
    schedule,
  );
  speedLabel.textContent = '1×';
  $('exWalk').disabled = !nav.walkable;
  setMode('Fly');
  visit(origin);
  if (start?.row && !atlasState.veil) {
    // Carry the selected inventory into the camera, including a matched Live box.
    const target = start.group === 7 && start.id != null ? byId.get(start.id) : null;
    if (target?.group === containerLoot) select(target);
    else if (isLiveGroup(start.group) || (start.group === 7 && (start.row[10]?.hint || start.row[10]?.item)))
      select(markerFor(start.row));
  }
  returnPoint = start;

  try {
    const { dungeon } = await import('./dungeon.js');
    if (ctrl.signal.aborted) return;
    // Only show conditional containers when inspected or actually observed.
    const modelIds = new Set(models.map((row) => row[0]));
    if (!atlasState.veil) {
      if (start?.group === 7 && typeof start.id === 'number') modelIds.add(start.id);
      for (const [id, p] of byId) if (p.group === containerLoot && typeof id === 'number') modelIds.add(id);
    }

    world = dungeon(canvas, tier + 1, model, () => schedule(), showStatus, nav.ground, models, modelIds);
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
