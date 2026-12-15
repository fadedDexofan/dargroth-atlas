import type { Context } from './contours.js';
import type { Bounds } from './viewport.js';
import { ringLayer, windowBounds } from './viewport.js';
import { entry } from './entry.js';
import { planDetails, paintContours, outlinesPath, tracePath } from './contours.js';

// Each box is a local collider footprint in centimetres. Decorative details
// illustrate its category, not the texture or contents of the game asset.
type Layer = ReturnType<typeof ringLayer>;
type Outlines = [band: number, rings: number[][]][];
type Prop = [
  kind: string,
  x: number,
  z: number,
  y: number,
  w: number,
  d: number,
  h: number,
  angle: number,
  id?: number,
];
type Navigation = { data: number[][]; mask: number[]; clip: Record<number, number[]> };
export type Source = {
  navigation?: Navigation;
  mode: number;
  tier: number;
  filter: number;
  outlines: Outlines;
  data: number[][];
  plans: [Outlines, ...number[][][]];
  contours: number[][][];
  props: Prop[];
  survey: { tiles: number[][]; walls: number[][]; stairs: number[][] };
};
export type Frame = {
  x: number;
  y: number;
  zoom: number;
  angle: number;
  width: number;
  height: number;
  r: number;
  pad: number;
  furniture: boolean;
  secrets: boolean;
  boundary?: boolean;
};
export type Job = { source: Source | null; frame: Frame; preview: boolean };
export type Result = { view: Frame; image: ImageBitmap; preview: boolean; failed?: false };
export type Reply = Result | { failed: true; message: string };

const woods = new Set(['chest', 'box', 'safe', 'jewel', 'cabinet']);

function floorBand(y: number) {
  return y < -160 ? 2 : y > 160 ? 3 : 1;
}

// Use exactly the triangle fans and clipped fragments that terrain() exposes
// to walking. A single nonzero fill must behave as a union at stacked levels,
// even where a clipped triangle has the opposite winding to its source face.
export function navigationPath({ data, mask, clip }: Navigation, filter: number) {
  const path = new Path2D();
  function triangle(a: number, b: number, x: number, y: number, u: number, v: number) {
    const area = (x - a) * (v - b) - (y - b) * (u - a);
    if (area === 0) return;
    path.moveTo(a / 100, b / 100);
    path.lineTo((area > 0 ? x : u) / 100, (area > 0 ? y : v) / 100);
    path.lineTo((area > 0 ? u : x) / 100, (area > 0 ? v : y) / 100);
    path.closePath();
  }
  for (const i of mask) {
    const row = entry(data, i);
    if (filter && floorBand(entry(row, 0)) !== filter) continue;
    const fragments = clip[i];
    if (fragments) {
      for (let j = 0; j < fragments.length; j += 9)
        triangle(
          entry(fragments, j),
          entry(fragments, j + 1),
          entry(fragments, j + 3),
          entry(fragments, j + 4),
          entry(fragments, j + 6),
          entry(fragments, j + 7),
        );
    } else {
      for (let j = 6; j < row.length; j += 2)
        triangle(entry(row, 2), entry(row, 3), entry(row, j - 2), entry(row, j - 1), entry(row, j), entry(row, j + 1));
    }
  }
  return path;
}

export function hatch(g: Context, left: number, top: number, width: number, height: number) {
  g.fillStyle = '#08182199';
  g.fillRect(left, top, width, height);
  g.strokeStyle = '#b4cfc327';
  g.lineWidth = 1;
  g.beginPath();
  for (let x = 12 * Math.floor((left + top) / 12) - top; x < left + width + height; x += 12) {
    g.moveTo(x, top);
    g.lineTo(x - height, top + height);
  }
  g.stroke();
}

// Erase the full navigation union from a temporary sheet. Inverting each
// triangle with evenodd would hatch overlaps between otherwise valid paths.
function shadeBoundary(g: Context, path: Path2D, r: number) {
  const { width, height } = g.canvas;
  const sheet = typeof document === 'undefined' ? new OffscreenCanvas(width, height) : document.createElement('canvas');
  if (sheet.width !== width) sheet.width = width;
  if (sheet.height !== height) sheet.height = height;
  const mask = sheet.getContext('2d', { willReadFrequently: true });
  if (!mask) throw Error('Navigation overlay canvas unavailable');
  mask.scale(r, r);
  hatch(mask, 0, 0, width / r, height / r);
  mask.globalCompositeOperation = 'destination-out';
  mask.setTransform(g.getTransform());
  mask.fillStyle = '#000';
  mask.fill(path);
  g.save();
  g.resetTransform();
  g.drawImage(sheet, 0, 0);
  g.restore();
}

// Plan view in centimetres. The stone cap spans the mouth and two side
// supports carry the axle. Keep the aperture visible at the overview scale.
function bell(g: Context, zoom: number) {
  function ring(radius: number, color: string) {
    g.beginPath();
    g.arc(0, 0, radius, 0, 2 * Math.PI);
    g.fillStyle = color;
    g.fill();
    g.stroke();
  }
  g.lineWidth = Math.max(4, 92 / zoom);
  g.strokeStyle = '#42352a';
  ring(355, '#cbbd9e');
  ring(216, '#a89f8a');
  ring(176, '#253438');
  for (const x of [-225, 225]) {
    g.fillStyle = '#9c917c';
    g.fillRect(x - 55, -55, 110, 110);
    g.strokeRect(x - 55, -55, 110, 110);
  }
  g.fillStyle = '#e3bc76';
  g.fillRect(-280, -13, 560, 26);
  g.strokeRect(-280, -13, 560, 26);
  // The upper lip and crown obscure the middle of the axle from above.
  ring(125, '#995f30');
  if (zoom >= 7) {
    ring(92, '#bd8651');
    ring(63, '#d5a463');
    ring(33, '#ebc786');
  }
}

function paintInteriors(
  g: Context,
  rows: Prop[],
  zoom: number,
  filter: number,
  contains: (x: number, z: number, radius: number) => boolean,
) {
  if (zoom < 3) return;
  for (const [kind, x, z, y, w, d, , angle] of rows) {
    const band = floorBand(y);
    if ((filter && filter !== band) || !contains(x / 100, z / 100, Math.max(w, d) * 0.01)) continue;
    g.save();
    g.translate(x / 100, z / 100);
    g.rotate((Math.PI * angle) / 180);
    g.scale(0.01, 0.01);
    if (kind === 'bell') {
      bell(g, zoom);
      g.restore();
      continue;
    }
    const a = -w / 2,
      b = -d / 2;
    g.lineWidth = Math.max(2, 78 / zoom);
    g.fillStyle = '#160f0a59';
    g.fillRect(a + 9, b + 10, w, d);
    const bed = kind === 'bed',
      stone = kind === 'statue',
      chest = woods.has(kind);
    g.fillStyle = bed ? '#6d8982' : stone ? '#787e77' : chest ? '#b9662b' : kind === 'shelf' ? '#79513a' : '#a57d51';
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

export function createFloor({
  navigation,
  tier,
  mode,
  filter: F,
  plans,
  data,
  outlines,
  contours,
  survey,
  props,
}: Source) {
  const raw = mode === 2,
    highlight = mode === 3,
    planMode = highlight || mode === 0;
  const overlay = new Path2D();
  if (highlight) {
    for (const [k, rings] of outlines) if (!F || k === F) outlinesPath(rings, overlay);
  }

  const palette = planMode ? ['', '#e2d6b8', '#78bac6', '#e7a359'] : ['', '#e6d8b6', '#70b3c7', '#f2a355'];

  const paths: [string, Layer][] = [];
  for (const [k, rings] of planMode ? plans[0] : outlines) {
    if (F && F !== k) continue;
    const loops = raw ? data.filter((f) => floorBand(entry(f, 0)) === k).map((f) => f.slice(2)) : rings;
    paths.push([k + entry(palette, k), ringLayer(loops)]);
  }

  const layers: {
    detail?: ReturnType<typeof planDetails>;
    tiles?: Layer;
    section?: Layer;
    treads?: Layer;
  } = {};
  if (planMode) {
    if (F < 2) {
      layers.detail = planDetails(tier + 1, contours, ringLayer);
      layers.tiles = ringLayer(survey.tiles);
      layers.section = ringLayer(survey.walls);
    }

    layers.treads = ringLayer(
      survey.stairs.filter((row) => !F || F === floorBand(entry(row, 0))).map((row) => row.slice(1)),
    );
  }

  const lines = planMode && F < 2 ? planLines(plans) : null;
  let path: Path2D | undefined;
  const boundary = () => navigation && (path ??= navigationPath(navigation, F));
  return { layers, paths, lines, overlay, planMode, highlight, filter: F, props, boundary };
}

function planLines(plans: Source['plans']) {
  const jamb = new Path2D();
  const pass = new Path2D();
  const tip = new Path2D();
  const hidden = new Path2D();
  const joints = new Path2D();

  const [, , doors, , secrets, seams] = plans;
  if (!doors || !secrets || !seams) throw RangeError('Missing floor plan strokes');
  for (const stroke of secrets) tracePath(hidden, stroke);
  for (const stroke of seams) tracePath(joints, stroke);
  for (const door of doors) {
    const u = entry(door, 0) / 100,
      v = entry(door, 1) / 100,
      b = entry(door, 2) / 100,
      d = entry(door, 3) / 100;
    const X = (u + b) / 2,
      Y = (v + d) / 2,
      U = (b - u) / 4,
      V = (d - v) / 4;
    for (const s of [-1, 1]) {
      jamb.moveTo(X + 2 * s * U, Y + 2 * s * V);
      jamb.lineTo(X + 1.14 * s * U, Y + 1.14 * s * V);
      tip.moveTo(X + 1.14 * s * U - 0.56 * V, Y + 1.14 * s * V + 0.56 * U);
      tip.lineTo(X + 1.14 * s * U + 0.56 * V, Y + 1.14 * s * V - 0.56 * U);
    }
    pass.moveTo(X - 1.07 * U, Y - 1.07 * V);
    pass.lineTo(X + 1.07 * U, Y + 1.07 * V);
  }
  return { jamb, pass, tip, hidden, joints };
}

function drawPaths(
  g: Context,
  view: Bounds,
  scene: ReturnType<typeof createFloor>,
  zoom: number,
  secrets: boolean,
  walkable?: Path2D,
) {
  const { layers, paths, lines, overlay, planMode, highlight } = scene;
  const { detail } = layers;
  const tiles = layers.tiles?.(view),
    section = layers.section?.(view),
    treads = layers.treads?.(view);
  let ink = '#0d181d';

  function pen(p: Path2D, color: string, width: number) {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.stroke(p);
  }

  // The simplified plan can miss narrow pieces of the actual walking surface.
  if (walkable) {
    g.fillStyle = scene.filter === 2 ? '#78bac6' : scene.filter === 3 ? '#e7a359' : '#e2d6b8';
    g.fill(walkable);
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
      pen(lines.joints, '#52472835', 0.75 / zoom);
      g.restore();
    }
  }

  if (detail) paintContours(g, detail, zoom, false, view);
  if (highlight) {
    g.fillStyle = '#0a968477';
    g.fill(walkable ?? overlay);
  }

  if (treads && zoom >= 3) {
    g.fillStyle = '#bd895e';
    g.fill(treads);
    pen(treads, '#594332', Math.min(0.1, 0.8 / zoom));
  }

  if (!lines) return;
  const { hidden, jamb, pass, tip } = lines;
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

  pen(jamb, '#fff3ce', 0.98);
  pen(jamb, ink, Math.max(0.77, 1.1 / zoom));

  g.lineCap = 'butt';
  pen(pass, '#e4d6b4', 1.15);
  pen(pass, '#a44d20', Math.max(0.19, 1.2 / zoom));
  pen(tip, ink, 0.27);
  if (secrets) {
    g.setLineDash([0.54, 0.29]);
    pen(hidden, '#8544b7', 0.38);
    g.setLineDash([]);
  }
}

export function renderFloor(g: Context, scene: ReturnType<typeof createFloor>, frame: Frame) {
  const { width: w, height: h, pad, x, y, zoom, angle, furniture, secrets } = frame;
  const cos = Math.cos(angle),
    sin = Math.sin(angle);

  const world = (u: number, v: number): [number, number] => [
    ((u - x) * cos + (v - y) * sin) / zoom,
    ((v - y) * cos - (u - x) * sin) / zoom,
  ];
  const corners = [world(-pad, -pad), world(w + pad, -pad), world(-pad, h + pad), world(w + pad, h + pad)];
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  g.scale(zoom, zoom);
  g.lineJoin = 'round';
  g.lineWidth = 0.72 / zoom;
  const walkable = frame.boundary ? scene.boundary() : undefined;
  drawPaths(g, windowBounds(corners, zoom), scene, zoom, secrets, walkable);
  if (scene.planMode && furniture) {
    paintInteriors(g, scene.props, zoom, scene.filter, (u, v, size) => {
      const px = x + zoom * (u * cos - v * sin),
        py = y + zoom * (v * cos + u * sin),
        r = size * zoom;

      return px > -r - pad && py > -r - pad && px < w + pad + r && py < h + pad + r;
    });
  }

  if (walkable) shadeBoundary(g, walkable, frame.r);
  g.restore();
}
