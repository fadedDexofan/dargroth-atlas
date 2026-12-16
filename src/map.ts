import { captions as placeNames } from './places.js';
import type { Source } from './floor.js';
import { entry, required } from './entry.js';
import type { Pixel, Rect } from './comparison.js';
import { frameControls, recordFrame } from './frame-stats.js';
import { liveHudControls } from './live-hud.js';
import { createFloorCache } from './floor-cache.js';
import { translate } from './language.js';
import { atlasState, $, g, enabled, c, info } from './ui.js';
import { paintAreas, type AreaHit } from './zones.js';
import {
  zoneLayers,
  bounds,
  contours,
  planData as data,
  data as navigationData,
  terrainMask,
  outlines,
  plans,
  surveys,
  interiors,
} from './catalog.js';
import { createFloor, renderFloor } from './floor.js';

type Layers = {
  sync: () => void;
  behind: () => void;
  avatar: () => void;
  spotlight: () => Pixel | null;
  placeSteps: (controls: Rect[]) => void;
  dots: (controls: Rect[], overlays: Rect[]) => void;
  paintSteps: () => void;
};

let layers: Layers;

function project(u: number, v: number): Pixel {
  return [
    atlasState.offsetX + atlasState.zoom * (u * Math.cos(atlasState.angle) - v * Math.sin(atlasState.angle)),
    atlasState.offsetY + atlasState.zoom * (v * Math.cos(atlasState.angle) + u * Math.sin(atlasState.angle)),
  ];
}

function world(u: number, v: number): Pixel {
  return [
    ((u - atlasState.offsetX) * Math.cos(atlasState.angle) + (v - atlasState.offsetY) * Math.sin(atlasState.angle)) /
      atlasState.zoom,
    ((v - atlasState.offsetY) * Math.cos(atlasState.angle) - (u - atlasState.offsetX) * Math.sin(atlasState.angle)) /
      atlasState.zoom,
  ];
}

function focus(u: number, v: number, X = atlasState.width / 2, Y = atlasState.height / 2) {
  let [p, q] = project(u, v);
  atlasState.offsetX += X - p;
  atlasState.offsetY += Y - q;
  draw();
}

function fit(full: boolean | 0 | 1) {
  atlasState.fitMode = full ? 1 : 0;
  let [l, t, b, d] = entry(bounds, atlasState.tier);
  if (full) {
    l = t = 0;
    b = 0;
    d = 0;
    for (let f of entry(data, atlasState.tier))
      for (let j = 2; j < f.length; j += 2) {
        b = Math.max(b, required(f[j]) / 100 + 2);
        d = Math.max(d, required(f[j + 1]) / 100 + 2);
      }
  }

  let C = Math.abs(Math.cos(atlasState.angle)),
    S = Math.abs(Math.sin(atlasState.angle));
  atlasState.zoom =
    0.96 *
    Math.min(
      (atlasState.width - (atlasState.width < 600 ? 36 : 62)) / (C * b + S * d),
      Math.max(80, atlasState.height - 36) / (C * d + S * b),
    );
  atlasState.offsetX = atlasState.offsetY = 0;
  focus(l + b / 2, t + d / 2);
}

let scene: ReturnType<typeof createFloor>;

let revision: string;

let source: Source;
const cache = createFloorCache(draw);

function build() {
  const tier = atlasState.tier,
    mode = $('dim').selectedIndex,
    filter = $('heightFilter').selectedIndex;
  const key = [tier, mode, filter].join('/');
  if (revision !== key) {
    revision = key;
    source = {
      tier,
      mode,
      filter,
      navigation: {
        data: entry(navigationData, tier),
        mask: entry(terrainMask, tier),
        clip: entry(surveys, tier).clip,
      },
      plans: entry(plans, tier),
      data: entry(data, tier),
      outlines: entry(outlines, tier),
      contours: entry(contours, tier),
      survey: entry(surveys, tier),
      props: entry(interiors, tier).props,
    };
    scene = createFloor(source);
  }

  const { highlight, planMode } = scene;
  const raw = mode === 2;
  layers.sync();
  $('meta').textContent = highlight
    ? translate('Teal shading shows walkable areas.')
    : planMode
      ? translate('Copper lines mark openings.')
      : raw
        ? translate('The game uses this mesh to calculate paths.')
        : translate('Outlines follow the edges of the navigation mesh.');
  draw();
}

const captions = placeNames.map((tier) => tier.map(([x, z, name]) => [x, z, translate(name)] as const));

const ringRadius = 18;
const captionFont = '600 12px system-ui';
const labelOffset = 38;

// Keep clustered pins clear of the search ring and its label. Moving the
// finished clusters preserves their membership and keeps each pin clickable.
function reserveLandmark(overlays: Rect[], selection: Pixel | null) {
  const target = atlasState.beacon;
  if (!selection || !target?.[3] || !info.hidden || atlasState.veil || $('heightFilter').selectedIndex) return overlays;
  const [x, y] = selection;
  if (x < 0 || y < 0 || x > atlasState.width || y > atlasState.height) return overlays;
  g.save();
  g.font = captionFont;
  const half = g.measureText(target[3]).width / 2 + 27;
  g.restore();
  const top = y - labelOffset >= 50 ? y - labelOffset : y + labelOffset;
  const gap = ringRadius + 15;
  const reserved: Rect[] = [
    [x - gap, x + gap, y - gap, y + gap],
    [x - half, x + half, top - 28, top + 28],
  ];
  return [...overlays, ...reserved];
}

function printNames(controls: Rect[], nav: HTMLElement | null, selection: Pixel | null) {
  if (atlasState.veil || $('heightFilter').selectedIndex) return;
  const names = $('names').checked;
  const labels = entry(captions, atlasState.tier);
  const beacon = atlasState.beacon;
  // A search result labels its ring even if the general label layer is off.
  const selected =
    info.hidden && beacon?.[3] && beacon[0] === atlasState.tier
      ? labels.find(([x, z]) => x === beacon[1] && z === beacon[2])
      : undefined;
  if (!names && !selected) return;
  const visible = selected ? (names ? [selected, ...labels.filter((item) => item !== selected)] : [selected]) : labels;
  const navLeft = nav?.offsetLeft ?? Infinity,
    navTop = nav?.offsetTop ?? Infinity;
  g.save();
  g.font = captionFont;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const taken: [number, number, number, number][] = [
    ...atlasState.spots,
    ...atlasState.bins.map((o): Pixel => [o.u, o.v]),
    ...atlasState.notes.filter((v) => v[0] === atlasState.tier).map((v) => project(v[1], v[2])),
  ].map(([X, Y]) => [X, Y, 15, 15]);
  // A selected point may be offset from its badge or have no badge at all.
  if (selection) taken.push([selection[0], selection[1], ringRadius + 1, ringRadius + 1]);
  for (const [left, right, top, bottom] of controls)
    taken.push([(left + right) / 2, (top + bottom) / 2, (right - left) / 2, (bottom - top) / 2]);
  let count = 0;
  for (let [u, v, name] of visible) {
    if ((atlasState.zoom < 3 && count >= 4) || (atlasState.width < 580 && atlasState.zoom < 5 && count >= 2)) break;
    let [X, Y] = project(u, v);
    if (X < 0 || Y < 0 || X > atlasState.width || Y > atlasState.height) continue;
    let W = g.measureText(name).width / 2 + 8;
    const positions: Pixel[] = [
      [0, -29],
      [0, 29],
      [W + 23, 0],
      [-W - 23, 0],
      [W + 16, -25],
      [-W - 16, 25],
    ];
    if (selected && name === selected[2]) {
      positions.unshift([0, -labelOffset], [0, labelOffset]);
      // Try the sides of the ring when a personal note or a toolbar
      // occupies both vertical positions on a narrow screen.
      for (const dy of [-54, 54, -80, 80]) for (const dx of [0, -32, 32, -64, 64]) positions.push([dx, dy]);
    }
    // When the ring displaces a nearby landmark, try longer leaders
    // before dropping its name. Leave the usual positions first.
    if (selection && Math.abs(X - selection[0]) < W + ringRadius && Math.abs(Y - selection[1]) < 58) {
      positions.push([0, -58], [0, 58]);
      for (const dx of [W + 23, -W - 23]) positions.push([dx, -36], [dx, 36]);
    }
    // In a crowded corner, try a longer leader above the zoom controls.
    if (Y > navTop && X + W + 3 > navLeft) positions.push([0, -3 * 29]);
    for (const [dx, dy] of positions) {
      const b = X + dx,
        d = Y + dy;
      if (
        (d + 12 > navTop && b + W + 3 > navLeft) ||
        b - W < 6 ||
        b + W > atlasState.width - 6 ||
        d < 50 ||
        d > atlasState.height - 62 ||
        taken.some(([e, f, r, t]) => Math.abs(e - b) < r + W + 3 && Math.abs(f - d) < t + 12)
      )
        continue;
      count++;
      taken.push([b, d, W, 11]);
      g.beginPath();
      g.moveTo(b, d);
      g.lineTo(X, Y);
      g.strokeStyle = '#101b20aa';
      g.lineWidth = 2.2;
      g.stroke();
      g.strokeStyle = '#e9c68b';
      g.lineWidth = 0.85;
      g.stroke();
      g.fillStyle = '#101c22f5';
      g.beginPath();
      g.roundRect(b - W, d - 10, W * 2, 20, 4);
      g.fill();
      g.strokeStyle = '#9a8866';
      g.stroke();
      g.fillStyle = '#ffebc6';
      g.fillText(name, b, d);
      break;
    }
  }

  g.restore();
}

export function initMap(overlays: Layers) {
  layers = overlays;
  c.addEventListener('atlas-stats', draw);
}

function draw() {
  // The full-screen terrain covers the map. Its close handler paints the latest state.
  if ($('relief').open) return;
  if (!atlasState.dirty) {
    atlasState.dirty = true;
    requestAnimationFrame((now) => {
      atlasState.dirty = false;
      if ($('relief').open || $('explorer').open) return;
      recordFrame(c, 'Canvas 2D', now, [atlasState.offsetX, atlasState.offsetY, atlasState.angle, atlasState.zoom]);
      paint(false);
    });
  }
}

function background(g: CanvasRenderingContext2D, w: number, h: number, meters: number) {
  const wash = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * 0.62);
  wash.addColorStop(0, '#213638');
  wash.addColorStop(1, '#10191d');
  g.fillStyle = wash;
  g.fillRect(0, 0, w + 1, h + 1);
  const spacing = meters * atlasState.zoom;

  g.save();
  g.translate(atlasState.offsetX, atlasState.offsetY);
  g.rotate(atlasState.angle);
  const corners = [world(0, 0), world(w, 0), world(0, h), world(w, h)];
  const extent = (i: 0 | 1): [number, number] => {
    const axis = corners.map((point) => point[i] / meters);
    return [Math.floor(Math.min(...axis)), Math.ceil(Math.max(...axis))];
  };
  const [x0, x1] = extent(0),
    [y0, y1] = extent(1);
  g.strokeStyle = '#86baa710';
  g.lineWidth = 1;
  g.beginPath();
  for (let x = x0; x <= x1; x++) {
    g.moveTo(x * spacing, y0 * spacing);
    g.lineTo(x * spacing, y1 * spacing);
  }

  for (let y = y0; y <= y1; y++) {
    g.moveTo(x0 * spacing, y * spacing);
    g.lineTo(x1 * spacing, y * spacing);
  }

  g.stroke();
  g.restore();
}

function paintFloor(r: number, width: number, height: number, meters: number, exact: boolean) {
  const { offsetX: x, offsetY: y, angle, zoom, veil } = atlasState;
  const frame = {
    x,
    y,
    width,
    height,
    zoom,
    angle,
    pad: 0,
    r,
    furniture: $('furniture').checked && !veil,
    boundary: $('boundary').checked,
    secrets: enabled.has(4) && !veil,
  };
  background(g, width, height, meters);
  if (exact || !cache.draw(g, source, frame)) renderFloor(g, scene, frame);
}

$('boundary').onchange = draw;

function planControls(meters: number) {
  const hint = atlasState.pin
    ? translate('Tap the map to add a marker')
    : !atlasState.storageAvailable
      ? translate('Browser storage unavailable.')
      : $('heightFilter').selectedIndex
        ? $('heightFilter').value
        : '';
  if ($('hint').textContent !== hint) $('hint').textContent = hint;

  // The ruler width changes with zoom. Use the incoming width so we can
  // read layout once, before writing the new ruler and compass styles.
  const controls: Rect[] = [];
  const scale = $('scale');
  if (scale.offsetHeight) {
    const x = scale.offsetLeft,
      y = scale.offsetTop;
    controls.push([x - 18, x + meters * atlasState.zoom + 18, y - 18, y + scale.offsetHeight + 18]);
  }
  if (hint) {
    // The hint sits below the changing HUD height.
    const map = c.getBoundingClientRect();
    const box = $('hint').getBoundingClientRect();
    controls.push([
      box.left - map.left - 18,
      box.right - map.left + 18,
      box.top - map.top - 18,
      box.bottom - map.top + 18,
    ]);
  }

  return controls;
}

export let areaHits: AreaHit[] = [];

function paint(exact = true) {
  let r = c.width / atlasState.width;
  g.setTransform(r, 0, 0, r, 0, 0);
  const { width: w, height: h } = atlasState;
  const meters = [0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500].find((n) => atlasState.zoom * n >= 45) || 500;

  paintFloor(r, w, h, meters, exact);

  areaHits = atlasState.veil
    ? []
    : paintAreas(
        g,
        entry(zoneLayers, atlasState.tier),
        project,
        $('heightFilter').selectedIndex,
        Infinity,
        atlasState.zoom,
      );
  layers.behind();
  const overlays = exact ? [] : [...planControls(meters), ...liveHudControls(c)];
  const controls = exact ? [] : frameControls(c);
  layers.placeSteps(controls);
  const selection = layers.spotlight();
  layers.dots(controls, reserveLandmark(overlays, selection));
  printNames([...controls, ...overlays], exact ? null : $('plus').parentElement, selection);
  layers.paintSteps();
  g.font = 'bold 14px system-ui';
  g.lineWidth = 4;
  g.strokeStyle = '#10191d';
  g.fillStyle = '#ff926a';
  for (let [j, u, v, s] of atlasState.notes)
    if ($('mapPins').checked && atlasState.tier === j) {
      let [X, Y] = project(u, v);
      g.beginPath();
      g.arc(X, Y, 6, 0, 7);
      g.stroke();
      g.fill();
      g.strokeText(s, X + 10, Y + 4);
      g.fillText(s, X + 10, Y + 4);
    }

  layers.avatar();
  if (selection) {
    g.save();
    g.beginPath();
    g.arc(selection[0], selection[1], ringRadius, 0, 2 * Math.PI);
    // A dark edge keeps the selection visible against the light floor.
    g.strokeStyle = '#10191d';
    g.lineWidth = 4;
    g.stroke();
    g.strokeStyle = '#fff5b4';
    g.lineWidth = 2;
    g.stroke();
    g.restore();
  }
  // Keep layout reads in dots() ahead of DOM writes.
  const label = meters + translate(' m');
  if ($('scale').textContent !== label) $('scale').textContent = label;
  $('scale').style.width = meters * atlasState.zoom + 'px';
  const compass = $('center').firstElementChild;
  if (compass instanceof SVGElement) compass.style.transform = 'rotate(' + atlasState.angle + 'rad)';
}

function resize() {
  const center =
    atlasState.width && atlasState.height && atlasState.zoom
      ? world(atlasState.width / 2, atlasState.height / 2)
      : null;
  atlasState.width = c.clientWidth;
  atlasState.height = c.clientHeight;
  c.width = atlasState.width * devicePixelRatio;
  c.height = atlasState.height * devicePixelRatio;
  if (center && !atlasState.fitMode) focus(...center);
  else fit(atlasState.fitMode);
}

function zoom(f: number, X = atlasState.width / 2, Y = atlasState.height / 2) {
  atlasState.fitMode = 0;
  let p = world(X, Y);
  atlasState.zoom = Math.min(220, Math.max(0.2, atlasState.zoom * f));
  focus(...p, X, Y);
}

export { build, fit, zoom, world, focus, draw, paint, project, resize };
