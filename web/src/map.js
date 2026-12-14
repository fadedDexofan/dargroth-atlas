import { frameControls, recordFrame } from './frame-stats.js';
import { createFloorCache } from './floor-cache.js';
import { translate } from './language.js';
import { atlasState, $, g, enabled, c } from './ui.js';
import { bounds, contours, planData as data, outlines, plans, surveys, interiors } from './catalog.js';
import { createFloor, renderFloor } from './floor.js';
import { sync, dots, spotlight } from './markers.js';
import { behind, avatar } from './live.js';
import { placeSteps, paintSteps } from './route.js';

/**
 * @param {number} u
 * @param {number} v
 * @returns {import('./comparison.js').Pixel}
 */
function project(u, v) {
  return [
    atlasState.offsetX +
      atlasState.zoom * (u * Math.cos(atlasState.angle) - v * Math.sin(atlasState.angle)),
    atlasState.offsetY +
      atlasState.zoom * (v * Math.cos(atlasState.angle) + u * Math.sin(atlasState.angle)),
  ];
}

/**
 * @param {number} u
 * @param {number} v
 * @returns {import('./comparison.js').Pixel}
 */
function world(u, v) {
  return [
    ((u - atlasState.offsetX) * Math.cos(atlasState.angle) +
      (v - atlasState.offsetY) * Math.sin(atlasState.angle)) /
      atlasState.zoom,
    ((v - atlasState.offsetY) * Math.cos(atlasState.angle) -
      (u - atlasState.offsetX) * Math.sin(atlasState.angle)) /
      atlasState.zoom,
  ];
}

/**
 * @param {number} u
 * @param {number} v
 */
function focus(u, v, X = atlasState.width / 2, Y = atlasState.height / 2) {
  let [p, q] = project(u, v);
  atlasState.offsetX += X - p;
  atlasState.offsetY += Y - q;
  draw();
}

/** @param {boolean | 0 | 1} full */
function fit(full) {
  atlasState.fitMode = full ? 1 : 0;
  let [l, t, b, d] = bounds[atlasState.tier];
  if (full) {
    l = t = 0;
    b = 0;
    d = 0;
    for (let f of data[atlasState.tier])
      for (let j = 2; j < f.length; j += 2) {
        b = Math.max(b, f[j] / 100 + 2);
        d = Math.max(d, f[j + 1] / 100 + 2);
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

/** @type {ReturnType<typeof createFloor>} */
let scene;
/** @type {string} */
let revision;
/** @type {import('./floor.js').Source} */
let source;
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
      plans: plans[tier],
      data: data[tier],
      outlines: outlines[tier],
      contours: contours[tier],
      survey: surveys[tier],
      props: interiors[tier].props,
    };
    scene = createFloor(source);
  }

  const { highlight, planMode } = scene;
  const raw = mode === 2;
  sync();
  $('meta').textContent = highlight
    ? translate(' · Teal shows navigation')
    : planMode
      ? translate(' · Copper marks thresholds')
      : raw
        ? translate(' · Original mesh')
        : translate(' · Outlines');
  draw();
}

/** @type {[number, number, string][][]} */
const captions = [
  [
    [45, 20, translate('Collider')],
    [129, 107, translate('Great hall')],
    [210, 307, translate('Prison')],
    [246, 201, translate('Temple of Sool')],
    [66, 247, translate('Wounded warrior')],
    [129, 242, translate('Bell')],
    [94, 130, translate('Storage')],
    [176, 185, translate('Workshop')],
    [114, 234, translate('Camp')],
    [174, 166, translate('Control room')],
    [163, 206, translate('Armory')],
  ],
  [
    [72, 147, translate('The Hall of Heroes')],
    [104, 153, translate('Library')],
    [145, 81, translate('Alchemy room')],
    [181, 230, translate('Avallor’s tomb')],
    [216, 192, translate('Burial hall')],
    [81, 116, translate('Barracks')],
    [159, 122, translate('Workshop')],
    [140, 226, translate('Order altar')],
    [170, 80, translate('Infirmary')],
  ],
  [
    [71, 76, translate('The Heart of the Forge')],
    [112, 109, translate('Forge')],
    [280, 230, translate('Teralixor’s hall')],
    [53, 139, translate('Gate')],
    [120, 123, translate('Architect’s quarters')],
    [145, 200, translate('Weapons store')],
    [304, 106, translate('Side rooms')],
  ],
  [
    [151, 156, translate('Beacon')],
    [173, 78, translate('Lift')],
    [212, 327, translate('Three-Headed One')],
    [72, 156, translate('Debris')],
    [118, 248, translate('Museum')],
    [210, 35, translate('Tower')],
    [72, 295, translate('Distillery')],
  ],
];

function printNames() {
  if (atlasState.veil || !$('names').checked || $('heightFilter').selectedIndex) return;
  g.save();
  g.font = '600 12px system-ui';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  let taken = [
    ...atlasState.spots,
    ...atlasState.bins.map((o) => [o.u, o.v]),
    ...atlasState.notes.filter((v) => v[0] === atlasState.tier).map((v) => project(v[1], v[2])),
  ].map(([X, Y]) => [X, Y, 15, 15]);
  let count = 0;
  for (let [u, v, name] of captions[atlasState.tier]) {
    if (
      (atlasState.zoom < 3 && count >= 4) ||
      (atlasState.width < 580 && atlasState.zoom < 5 && count >= 2)
    )
      break;
    let [X, Y] = project(u, v);
    if (X < 0 || Y < 0 || X > atlasState.width || Y > atlasState.height) continue;
    let W = g.measureText(name).width / 2 + 8;
    for (let [dx, dy] of [
      [0, -29],
      [0, 29],
      [W + 23, 0],
      [-W - 23, 0],
      [W + 16, -25],
      [-W - 16, 25],
    ]) {
      let b = X + dx,
        d = Y + dy;
      if (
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

c.addEventListener('atlas-stats', draw);

function draw() {
  // The full-screen terrain covers the map. Its close handler paints the latest state.
  if ($('relief').open) return;
  if (!atlasState.dirty) {
    atlasState.dirty = true;
    requestAnimationFrame((now) => {
      atlasState.dirty = false;
      if ($('relief').open || $('explorer').open) return;
      recordFrame(c, 'Canvas 2D', now, [
        atlasState.offsetX,
        atlasState.offsetY,
        atlasState.angle,
        atlasState.zoom,
      ]);
      paint(false);
    });
  }
}

/**
 * @param {CanvasRenderingContext2D} g
 * @param {number} w
 * @param {number} h
 * @param {number} meters
 */
function background(g, w, h, meters) {
  const wash = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * 0.62);
  wash.addColorStop(0, '#213638');
  wash.addColorStop(1, '#10191d');
  g.fillStyle = wash;
  g.fillRect(0, 0, w + 1, h + 1);
  const spacing = meters * atlasState.zoom;

  g.save();
  g.translate(atlasState.offsetX, atlasState.offsetY);
  g.rotate(atlasState.angle);
  const corners = [
    [0, 0],
    [w, 0],
    [0, h],
    [w, h],
  ].map(([x, y]) => world(x, y).map((n) => n / meters));
  /** @param {number} i */
  const extent = (i) => [
    Math.floor(Math.min(...corners.map((c) => c[i]))),
    Math.ceil(Math.max(...corners.map((c) => c[i]))),
  ];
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

/**
 * @param {number} r
 * @param {number} width
 * @param {number} height
 * @param {number} meters
 * @param {boolean} exact
 */
function paintFloor(r, width, height, meters, exact) {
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
    secrets: enabled.has(4) && !veil,
  };
  background(g, width, height, meters);
  if (exact || !cache.draw(g, source, frame)) renderFloor(g, scene, frame);
}

function paint(exact = true) {
  let r = c.width / atlasState.width;
  g.setTransform(r, 0, 0, r, 0, 0);
  const { width: w, height: h } = atlasState;
  const meters =
    [0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500].find((n) => atlasState.zoom * n >= 45) || 500;

  paintFloor(r, w, h, meters, exact);

  behind();
  const controls = exact ? [] : frameControls(c);
  placeSteps(controls);
  dots(controls);
  printNames();
  paintSteps();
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

  avatar();
  spotlight();
  // Keep layout reads in dots() ahead of DOM writes.
  const label = meters + translate(' m');
  if ($('scale').textContent !== label) $('scale').textContent = label;
  $('scale').style.width = meters * atlasState.zoom + 'px';
  const compass = $('center').firstElementChild;
  if (compass instanceof SVGElement) compass.style.transform = 'rotate(' + atlasState.angle + 'rad)';
  const hint = atlasState.pin
    ? translate('Tap the map to add a marker')
    : !atlasState.storageAvailable
      ? translate('Browser storage unavailable.')
      : $('heightFilter').selectedIndex
        ? $('heightFilter').value
        : '';
  if ($('hint').textContent !== hint) $('hint').textContent = hint;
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

/**
 * @param {number} f
 */
function zoom(f, X = atlasState.width / 2, Y = atlasState.height / 2) {
  atlasState.fitMode = 0;
  let p = world(X, Y);
  atlasState.zoom = Math.min(220, Math.max(0.2, atlasState.zoom * f));
  focus(...p, X, Y);
}

export { build, fit, zoom, world, focus, draw, paint, project, resize };
