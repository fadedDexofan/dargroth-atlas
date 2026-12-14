import { ringLayer, windowBounds } from './viewport.js';
import { planDetails, paintContours } from './contours.js';

// Each box is a local collider footprint in centimetres. Decorative details
// illustrate its category, not the texture or contents of the game asset.
/**
 * @typedef {import('./contours.js').Context} Context
 * @typedef {import('./viewport.js').Bounds} Bounds
 * @typedef {ReturnType<typeof ringLayer>} Layer
 * @typedef {[band: number, rings: number[][]][]} Outlines
 * @typedef {[kind: string, x: number, z: number, y: number, w: number, d: number, h: number, angle: number, id?: number]} Prop
 * @typedef {{
 *   mode: number, tier: number, filter: number, outlines: Outlines, data: number[][],
 *   plans: [Outlines, ...number[][][]], contours: number[][][], props: Prop[],
 *   survey: {tiles: number[][], walls: number[][], stairs: number[][]}
 * }} Source
 * @typedef {{
 *   x: number, y: number, zoom: number, angle: number, width: number, height: number,
 *   r: number, pad: number, furniture: boolean, secrets: boolean
 * }} Frame
 * @typedef {{source: Source | null, frame: Frame, preview: boolean}} Job
 * @typedef {{view: Frame, image: ImageBitmap, preview: boolean, failed?: false}} Result
 * @typedef {Result | {failed: true, message: string}} Reply
 */
const woods = new Set(['chest', 'box', 'safe', 'jewel', 'cabinet']);

/**
 * @param {Context} g
 * @param {Prop[]} rows
 * @param {number} zoom
 * @param {number} filter
 * @param {(x: number, z: number, radius: number) => boolean} contains
 */
function paintInteriors(g, rows, zoom, filter, contains) {
  if (zoom < 3) return;
  for (const [kind, x, z, y, w, d, , angle] of rows) {
    const band = y < -160 ? 2 : y > 160 ? 3 : 1;
    if ((filter && filter !== band) || !contains(x / 100, z / 100, Math.max(w, d) * 0.01)) continue;
    g.save();
    g.translate(x / 100, z / 100);
    g.rotate((Math.PI * angle) / 180);
    g.scale(0.01, 0.01);
    const a = -w / 2,
      b = -d / 2;
    g.lineWidth = Math.max(2, 78 / zoom);
    g.fillStyle = '#160f0a59';
    g.fillRect(a + 9, b + 10, w, d);
    const bed = kind === 'bed',
      stone = kind === 'statue',
      chest = woods.has(kind);
    g.fillStyle = bed
      ? '#6d8982'
      : stone
        ? '#787e77'
        : chest
          ? '#b9662b'
          : kind === 'shelf'
            ? '#79513a'
            : '#a57d51';
    g.strokeStyle = '#493930';
    g.fillRect(a, b, w, d);
    g.strokeRect(a, b, w, d);
    if (zoom >= 7) {
      g.strokeStyle = '#ffeac484';
      g.lineWidth = Math.max(1.8, 55 / zoom);
      g.beginPath();
      g.moveTo(a + 4, -b - 4);
      g.lineTo(a + 4, b + 4);
      g.lineTo(-a - 4, b + 4);
      g.stroke();
      if (kind === 'crate') {
        g.strokeStyle = '#513625bd';
        g.beginPath();
        g.moveTo(a, b);
        g.lineTo(-a, -b);
        g.moveTo(-a, b);
        g.lineTo(a, -b);
        g.stroke();
      } else if (chest) {
        g.fillStyle = '#523a27';
        for (const j of [-0.29, 0.29]) g.fillRect(a, j * d - 4, w, 8);
        g.fillStyle = '#ffe397';
        g.fillRect(a, -7, w * 0.25, 14);
      } else if (bed) {
        g.fillStyle = '#efe3c9';
        g.fillRect(a + 6, b + 8, w - 12, d * 0.24);
      } else if (kind === 'table' || kind === 'shelf') {
        g.fillStyle = '#67462a91';
        for (let n = 1; n < 4; n++) g.fillRect(a + (n * w) / 4, b, 3, d);
      }
    }

    g.restore();
  }
}

/** @param {Source} source */
export function createFloor({ tier, mode, filter: F, plans, data, outlines, contours, survey, props }) {
  const raw = mode === 2,
    highlight = mode === 3,
    planMode = highlight || mode === 0;
  const overlay = new Path2D();
  if (highlight)
    for (let [k, rings] of outlines)
      if (!F || k === F)
        for (let f of rings) {
          overlay.moveTo(f[0] / 100, f[1] / 100);
          for (let j = 2; j < f.length; j += 2) overlay.lineTo(f[j] / 100, f[j + 1] / 100);
          overlay.closePath();
        }

  const palette = planMode
    ? ['', '#e2d6b8', '#78bac6', '#e7a359']
    : ['', '#e6d8b6', '#70b3c7', '#f2a355'];
  /** @type {[string, Layer][]} */
  const paths = [];
  for (const [k, rings] of planMode ? plans[0] : outlines) {
    if (F && F !== k) continue;
    const loops = raw
      ? data.filter((f) => (f[0] < -160 ? 2 : f[0] > 160 ? 3 : 1) === k).map((f) => f.slice(2))
      : rings;
    paths.push([k + palette[k], ringLayer(loops)]);
  }

  /**
   * @type {{
   *   detail?: ReturnType<typeof planDetails>, tiles?: Layer, section?: Layer, treads?: Layer
   * }}
   */
  const layers = {};
  if (planMode) {
    if (F < 2) {
      layers.detail = planDetails(tier + 1, contours, ringLayer);
      layers.tiles = ringLayer(survey.tiles);
      layers.section = ringLayer(survey.walls);
    }

    layers.treads = ringLayer(
      survey.stairs
        .filter(([h]) => !F || F === (h < -160 ? 2 : h > 160 ? 3 : 1))
        .map((row) => row.slice(1)),
    );
  }

  let lines = null;
  if (planMode && F < 2) {
    let [, , , , , jamb, pass, tip] = (lines = Array.from(
      {
        length: 8,
      },
      () => new Path2D(),
    ));
    const pathsByType = lines;
    const [, ...strokes] = plans;
    strokes.forEach((set, idx) => {
      if (idx === 0 || idx === 2) return;
      for (let f of set) {
        let [u, v, b, d] = f.map((v) => v / 100),
          p = pathsByType[idx];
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

  return { layers, paths, lines, overlay, planMode, highlight, filter: F, props };
}

/**
 * @param {Context} g
 * @param {Bounds} view
 * @param {ReturnType<typeof createFloor>} scene
 * @param {number} zoom
 * @param {boolean} secrets
 */
function drawPaths(g, view, scene, zoom, secrets) {
  const { layers, paths, lines, overlay, planMode, highlight } = scene;
  const { detail } = layers;
  const tiles = layers.tiles?.(view),
    section = layers.section?.(view),
    treads = layers.treads?.(view);
  let ink = '#0d181d';

  /**
   * @param {Path2D} p
   * @param {string} color
   * @param {number} width
   */
  function pen(p, color, width) {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.stroke(p);
  }

  for (const [key, layer] of paths) {
    const p = layer(view);
    if (tiles && key[0] === '1') {
      g.fillStyle = '#cbbd9e';
      g.fill(tiles, 'evenodd');
    }

    if (planMode) {
      pen(p, '#070f14', Math.max(0.68, 2 / zoom));
      pen(p, '#62787a', Math.max(0.4, 0.95 / zoom));
    }

    g.fillStyle = key.slice(1);
    g.fill(p);
    if (!planMode) pen(p, key.slice(1), 0.72 / zoom);
    if (lines && key[0] === '1' && zoom > 5) {
      g.save();
      g.clip(p);
      pen(lines[4], '#52472835', 0.75 / zoom);
      g.restore();
    }
  }

  if (detail) paintContours(g, detail, zoom, false, view);
  if (highlight) {
    g.fillStyle = '#0a968477';
    g.fill(overlay);
  }

  if (treads && zoom >= 3) {
    g.fillStyle = '#bd895e';
    g.fill(treads);
    pen(treads, '#594332', Math.min(0.1, 0.8 / zoom));
  }

  if (!lines) return;
  let [, , , hid, , jamb, pass, tip] = lines;
  g.lineJoin = 'round';
  g.lineCap = 'square';
  if (section) {
    g.lineJoin = 'round';
    if (zoom >= 4) {
      g.save();
      g.strokeStyle = '#44372218';
      g.lineWidth = 1.12;
      g.stroke(section);
      g.translate(0.19, 0.24);
      pen(section, '#372c2052', 0.34);
      g.restore();
    }

    pen(section, '#f7e8bd', 0.18);
    g.fillStyle = zoom < 5 ? ink : '#243336';
    g.fill(section, 'evenodd');
    pen(section, '#18272c', Math.max(0.08, 0.78 / zoom));
    if (zoom > 9) pen(section, '#677672', 0.036);
  }

  for (let p of [jamb]) {
    pen(p, '#fff3ce', 0.98);
    pen(p, ink, Math.max(0.77, 1.1 / zoom));
  }

  g.lineCap = 'butt';
  pen(pass, '#e4d6b4', 1.15);
  pen(pass, '#a44d20', Math.max(0.19, 1.2 / zoom));
  pen(tip, ink, 0.27);
  if (secrets) {
    g.setLineDash([0.54, 0.29]);
    pen(hid, '#8544b7', 0.38);
    g.setLineDash([]);
  }
}

/**
 * @param {Context} g
 * @param {ReturnType<typeof createFloor>} scene
 * @param {Frame} frame
 */
export function renderFloor(g, scene, frame) {
  const { width: w, height: h, pad, x, y, zoom, angle, furniture, secrets } = frame;
  const cos = Math.cos(angle),
    sin = Math.sin(angle);
  /**
   * @param {number} u
   * @param {number} v
   * @returns {[number, number]}
   */
  const world = (u, v) => [
    ((u - x) * cos + (v - y) * sin) / zoom,
    ((v - y) * cos - (u - x) * sin) / zoom,
  ];
  const corners = [
    [-pad, -pad],
    [w + pad, -pad],
    [-pad, h + pad],
    [w + pad, h + pad],
  ].map(([x, y]) => world(x, y));
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  g.scale(zoom, zoom);
  g.lineJoin = 'round';
  g.lineWidth = 0.72 / zoom;
  drawPaths(g, windowBounds(corners, zoom), scene, zoom, secrets);
  if (scene.planMode && furniture) {
    paintInteriors(g, scene.props, zoom, scene.filter, (u, v, size) => {
      const px = x + zoom * (u * cos - v * sin),
        py = y + zoom * (v * cos + u * sin),
        r = size * zoom;

      return px > -r - pad && py > -r - pad && px < w + pad + r && py < h + pad + r;
    });
  }

  g.restore();
}
