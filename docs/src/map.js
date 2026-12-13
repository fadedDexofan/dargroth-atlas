import { previewTransform, ringLayer, windowBounds } from './viewport.js';
import { translate } from './language.js';
import { atlasState, $, g, enabled, c } from './ui.js';
import { bounds, contours, data, outlines, plans, surveys, interiors } from './catalog.js';
import { paintInteriors } from './interiors.js';
import { planDetails, paintContours } from './contours.js';
import { sync, dots, spotlight } from './markers.js';
import { behind, avatar } from './live.js';
import { numbers } from './route.js';

function project(u, v) {
  return [
    atlasState.offsetX +
      atlasState.zoom * (u * Math.cos(atlasState.angle) - v * Math.sin(atlasState.angle)),
    atlasState.offsetY +
      atlasState.zoom * (v * Math.cos(atlasState.angle) + u * Math.sin(atlasState.angle)),
  ];
}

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

function focus(u, v, X = atlasState.width / 2, Y = atlasState.height / 2) {
  let [p, q] = project(u, v);
  atlasState.offsetX += X - p;
  atlasState.offsetY += Y - q;
  draw();
}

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

let layers, lines, planMode, overlay, highlight;

function build() {
  const F = $('heightFilter').selectedIndex,
    raw = $('dim').selectedIndex === 2;
  highlight = $('dim').selectedIndex === 3;
  planMode = highlight || $('dim').selectedIndex === 0;
  overlay = new Path2D();
  if (highlight)
    for (let [k, rings] of outlines[atlasState.tier])
      if (!F || k === F)
        for (let f of rings) {
          overlay.moveTo(f[0] / 100, f[1] / 100);
          for (let j = 2; j < f.length; j += 2) overlay.lineTo(f[j] / 100, f[j + 1] / 100);
          overlay.closePath();
        }

  const palette = planMode
    ? ['', '#e2d6b8', '#78bac6', '#e7a359']
    : ['', '#e6d8b6', '#70b3c7', '#f2a355'];
  atlasState.paths = [];
  for (const [k, rings] of planMode ? plans[atlasState.tier][0] : outlines[atlasState.tier]) {
    if (F && F !== k) continue;
    const loops = raw
      ? data[atlasState.tier]
          .filter((f) => (f[0] < -160 ? 2 : f[0] > 160 ? 3 : 1) === k)
          .map((f) => f.slice(2))
      : rings;
    atlasState.paths.push([k + palette[k], ringLayer(loops)]);
  }

  layers = {};
  if (planMode) {
    const survey = surveys[atlasState.tier];
    if (F < 2) {
      layers.detail = planDetails(atlasState.tier + 1, contours[atlasState.tier], ringLayer);
      layers.tiles = ringLayer(survey.tiles);
      layers.section = ringLayer(survey.walls);
    }

    layers.treads = ringLayer(
      survey.stairs
        .filter(([h]) => !F || F === (h < -160 ? 2 : h > 160 ? 3 : 1))
        .map((row) => row.slice(1)),
    );
  }

  lines = null;
  if (planMode && F < 2) {
    let [, , , , , jamb, pass, tip] = (lines = Array.from(
      {
        length: 8,
      },
      () => new Path2D(),
    ));
    plans[atlasState.tier].slice(1).forEach((set, idx) => {
      if (idx === 0 || idx === 2) return;
      for (let f of set) {
        let [u, v, b, d] = f.map((v) => v / 100),
          p = lines[idx];
        if (idx === 1) {
          const X = (u + b) / 2,
            Y = (v + d) / 2,
            U = (b - u) / 4,
            V = (d - v) / 4;
          for (let s of [-1, 1]) {
            jamb.moveTo(X + 2 * s * U, Y + 2 * s * V);
            jamb.lineTo(X + 1.14 * s * U, Y + 1.14 * s * V);
            tip.moveTo(X + 1.14 * s * U - 0.56 * V, Y + 1.14 * s * V + 0.56 * U);
            tip.lineTo(X + 1.14 * s * U + 0.56 * V, Y + 1.14 * s * V - 0.56 * U);
          }

          pass.moveTo(X - 1.07 * U, Y - 1.07 * V);
          pass.lineTo(X + 1.07 * U, Y + 1.07 * V);
          continue;
        }

        p.moveTo(u, v);
        for (let t = 2; t < f.length; t += 2) p.lineTo(f[t] / 100, f[t + 1] / 100);
      }
    });
  }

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

function floorplan(g, view) {
  const { detail } = layers;
  const tiles = layers.tiles?.(view),
    section = layers.section?.(view),
    treads = layers.treads?.(view);
  let ink = '#0d181d';

  function pen(p, color, width) {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.stroke(p);
  }

  for (const [key, layer] of atlasState.paths) {
    const p = layer(view);
    if (tiles && key[0] === '1') {
      g.fillStyle = '#cbbd9e';
      g.fill(tiles, 'evenodd');
    }

    if (planMode) {
      pen(p, '#070f14', Math.max(0.68, 2 / atlasState.zoom));
      pen(p, '#62787a', Math.max(0.4, 0.95 / atlasState.zoom));
    }

    g.fillStyle = key.slice(1);
    g.fill(p);
    if (!planMode) pen(p, key.slice(1), 0.72 / atlasState.zoom);
    if (lines && key[0] === '1' && atlasState.zoom > 5) {
      g.save();
      g.clip(p);
      pen(lines[4], '#52472835', 0.75 / atlasState.zoom);
      g.restore();
    }
  }

  if (detail) paintContours(g, detail, atlasState.zoom, false, view);
  if (highlight) {
    g.fillStyle = '#0a968477';
    g.fill(overlay);
  }

  if (treads && atlasState.zoom >= 3) {
    g.fillStyle = '#bd895e';
    g.fill(treads);
    pen(treads, '#594332', Math.min(0.1, 0.8 / atlasState.zoom));
  }

  if (!lines) return;
  let [, , , hid, , jamb, pass, tip] = lines;
  g.lineJoin = 'round';
  g.lineCap = 'square';
  if (section) {
    g.lineJoin = 'round';
    if (atlasState.zoom >= 4) {
      g.save();
      g.strokeStyle = '#44372218';
      g.lineWidth = 1.12;
      g.stroke(section);
      g.translate(0.19, 0.24);
      pen(section, '#372c2052', 0.34);
      g.restore();
    }

    pen(section, '#f7e8bd', 0.18);
    g.fillStyle = atlasState.zoom < 5 ? ink : '#243336';
    g.fill(section, 'evenodd');
    pen(section, '#18272c', Math.max(0.08, 0.78 / atlasState.zoom));
    if (atlasState.zoom > 9) pen(section, '#677672', 0.036);
  }

  for (let p of [jamb]) {
    pen(p, '#fff3ce', 0.98);
    pen(p, ink, Math.max(0.77, 1.1 / atlasState.zoom));
  }

  g.lineCap = 'butt';
  pen(pass, '#e4d6b4', 1.15);
  pen(pass, '#a44d20', Math.max(0.19, 1.2 / atlasState.zoom));
  pen(tip, ink, 0.27);
  if (!atlasState.veil && enabled.has(4)) {
    g.setLineDash([0.54, 0.29]);
    pen(hid, '#8544b7', 0.38);
    g.setLineDash([]);
  }
}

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

function draw() {
  if (!atlasState.dirty) {
    atlasState.dirty = true;
    requestAnimationFrame(() => {
      atlasState.dirty = false;
      paint(false);
    });
  }
}

let snapshot, settle;
const floor = $('stonework');

function background(g, w, h, pad, meters) {
  const wash = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * 0.62);
  wash.addColorStop(0, '#213638');
  wash.addColorStop(1, '#10191d');
  g.fillStyle = wash;
  g.fillRect(-pad, -pad, w + pad * 2, h + pad * 2);
  const spacing = meters * atlasState.zoom;

  g.save();
  g.translate(atlasState.offsetX, atlasState.offsetY);
  g.rotate(atlasState.angle);
  const corners = [
    [-pad, -pad],
    [w + pad, -pad],
    [-pad, h + pad],
    [w + pad, h + pad],
  ].map(([x, y]) => world(x, y).map((n) => n / meters));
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

function staticLayer(g, w, h, pad) {
  const corners = [
    [-pad, -pad],
    [w + pad, -pad],
    [-pad, h + pad],
    [w + pad, h + pad],
  ].map(([x, y]) => world(x, y));
  g.save();
  g.translate(atlasState.offsetX, atlasState.offsetY);
  g.rotate(atlasState.angle);
  g.scale(atlasState.zoom, atlasState.zoom);
  g.lineJoin = 'round';
  g.lineWidth = 0.72 / atlasState.zoom;
  floorplan(g, windowBounds(corners, atlasState.zoom));
  if (planMode && $('furniture').checked && !atlasState.veil) {
    paintInteriors(
      g,
      interiors[atlasState.tier].props,
      atlasState.zoom,
      $('heightFilter').selectedIndex,
      (u, v, size) => {
        const [x, y] = project(u, v),
          r = size * atlasState.zoom;

        return x > -r - pad && y > -r - pad && x < w + pad + r && y < h + pad + r;
      },
    );
  }

  g.restore();
}

// Keep POIs, hit targets, hero, labels and trail at the exact scale.
// The grid, stonework and furniture share a raster between nearby views.
function paintFloor(r, width, height, meters) {
  const { offsetX: x, offsetY: y, angle, zoom, veil } = atlasState;
  const band = [zoom >= 3, zoom >= 4, zoom >= 5, zoom > 5, zoom >= 6, zoom >= 7, zoom > 9].join();
  const key = [
    r,
    width,
    height,
    angle,
    veil,
    band,
    meters,
    enabled.has(4),
    $('furniture').checked,
  ].join('/');
  const reusable = snapshot?.layers === layers && snapshot?.key === key;
  const pad = Math.floor(84 * r) / r;
  clearTimeout(settle);
  if ((width + 2 * pad) * (height + 2 * pad) * r * r > 5_000_000 || !width || !height) {
    snapshot = null;
    if (floor.width) floor.width = 0;
    background(g, width, height, 0, meters);
    staticLayer(g, width, height, 0);

    return;
  }

  let move = reusable && previewTransform(snapshot, x, y, zoom);
  const stationary = move && snapshot.zoom === zoom && snapshot.x === x && snapshot.y === y;
  if (!move) {
    floor.width = Math.ceil((width + 2 * pad) * r);
    floor.height = Math.ceil((height + 2 * pad) * r);
    floor.style.width = floor.width / r + 'px';
    floor.style.height = floor.height / r + 'px';
    const ctx = floor.getContext('2d');
    ctx.setTransform(r, 0, 0, r, pad * r, pad * r);
    background(ctx, width, height, pad, meters);
    staticLayer(ctx, width, height, pad);
    snapshot = { layers, key, x, y, zoom, width, height, pad };
    move = { x: -pad, y: -pad, scale: 1 };
  } else if (!stationary) {
    settle = setTimeout(() => {
      snapshot = null;
      draw();
    }, 160);
  }

  floor.style.transform = 'translate(' + move.x + 'px,' + move.y + 'px) scale(' + move.scale + ')';
}

function paint(exact = true) {
  let r = c.width / atlasState.width;
  g.setTransform(r, 0, 0, r, 0, 0);
  const { width: w, height: h } = atlasState;
  const meters =
    [0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500].find((n) => atlasState.zoom * n >= 45) || 500;
  if (exact) {
    background(g, w, h, 0, meters);
    staticLayer(g, w, h, 0);
  } else {
    g.clearRect(0, 0, w, h);
    paintFloor(r, w, h, meters);
  }

  behind();
  numbers();
  dots();
  printNames();
  g.font = 'bold 14px system-ui';
  g.lineWidth = 4;
  g.strokeStyle = '#10191d';
  g.fillStyle = '#ff926a';
  for (let [j, u, v, s] of atlasState.notes)
    if (atlasState.tier === j) {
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
  $('center').firstElementChild.style.transform = 'rotate(' + atlasState.angle + 'rad)';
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

function zoom(f, X = atlasState.width / 2, Y = atlasState.height / 2) {
  atlasState.fitMode = 0;
  let p = world(X, Y);
  atlasState.zoom = Math.min(220, Math.max(0.2, atlasState.zoom * f));
  focus(...p, X, Y);
}

export { build, fit, zoom, world, focus, draw, paint, project, resize };
