import type { Row } from './map-layers.js';
import type { Pixel, Rect } from './comparison.js';
import { createCore } from './core.js';
import { entry, required } from './entry.js';
import { placeLabel } from './comparison.js';

type View = { left: number; top: number; x: number; y: number; cos: number; sin: number };
type Point = [group: number, x: number, z: number, height: number, ...unknown[]];

export type Bin<R> = { x: number; y: number; u: number; v: number; rows: R[]; connector: boolean };

// Shared by the 2D plan and the projected view. Numbered route targets
// reserve space first. Group coincident objects instead of dropping them.
// One call per layer. The core owns both buffers and may grow memory during
// layout, so only keep the input view until dispatch. Output is consumed now.
const core = createCore();
const directions = Float64Array.from({ length: 64 }, (_, i) => (i % 2 ? Math.sin : Math.cos)(Math.floor(i / 2) * 2.4));

type Project<R> = (x: number, z: number, height: number, row: R) => Pixel;

function rectangle(row: number[]): row is Rect {
  return (
    row.length === 4 && row[0] !== undefined && row[1] !== undefined && row[2] !== undefined && row[3] !== undefined
  );
}

// Each input row contains map X, Z and group. Relief projects height in JS.
// The shared float64 ABI keeps threshold comparisons in CSS coordinates.
export function layoutPoints<R extends Point>(
  rows: R[],
  project: Project<R>,
  width: number,
  height: number,
  reserved: ReadonlyArray<[x: number, y: number, step?: number]> = [],
  zoom: number = 0,
  controls: number[][] = [],
  view?: View,
  keepVisible: boolean = false,
): Bin<R>[] {
  const start = 10 + directions.length;
  const length = start + 3 * rows.length + 2 * reserved.length + 4 * controls.length;
  const ptr = core.prepare(length);
  if (!ptr) throw RangeError('Marker buffer exceeds available memory');
  const data = new Float64Array(core.memory.buffer, ptr, length);
  data.set([
    width,
    height,
    view?.left ?? Infinity,
    view?.top ?? Infinity,
    !keepVisible && zoom >= 12 ? Math.min(44, 18 + zoom * 0.55) : 0,
    view?.x ?? 0,
    view?.y ?? 0,
    view?.cos ?? 1,
    view?.sin ?? 0,
    view ? zoom : 1,
  ]);
  data.set(directions, 10);
  let pos = start,
    inFrame = 0;
  for (const row of rows) {
    if (view) {
      data[pos++] = row[1];
      data[pos++] = row[2];
    } else {
      const xy = project(row[1], row[2], row[3], row);
      if (keepVisible && xy[0] >= 0 && xy[0] <= width && xy[1] >= 0 && xy[1] <= height) inFrame++;
      data[pos++] = xy[0];
      data[pos++] = xy[1];
    }

    data[pos++] = row[0];
  }

  for (const point of reserved) {
    data[pos++] = point[0];
    data[pos++] = point[1];
  }

  // prepare() reuses memory. A short row would expose the previous frame's coordinates.
  if (!controls.every(rectangle)) throw RangeError('Invalid marker control rectangle');
  for (const rect of controls) {
    data.set(rect, pos);
    pos += 4;
  }

  const count = core.layout(rows.length, reserved.length);
  if (count < 0) throw RangeError('Invalid marker layout input');
  const placements = new Float64Array(core.memory.buffer, core.output(), count * 6);

  const bins: Bin<R>[] = [];
  for (let i = 0; i < placements.length; i += 6) {
    const index = required(placements[i]),
      code = required(placements[i + 1]);
    const group = code < 0 ? -1 - code : code;
    const row = entry(rows, index);
    const bin = bins[group];
    if (bin) {
      bin.rows.push(row);
      continue;
    }
    if (group !== bins.length) throw RangeError('Invalid marker group');
    bins.push({
      x: required(placements[i + 2]),
      y: required(placements[i + 3]),
      u: required(placements[i + 4]),
      v: required(placements[i + 5]),
      rows: [row],
      connector: code >= 0,
    });
  }

  // On dense projections the last trial position may lie behind a toolbar.
  // Only revisit unplaced in-frame rows. Never import an off-screen point.
  if (keepVisible && count < inFrame) {
    const input = new Float64Array(core.memory.buffer, ptr, length);
    let next = 0;
    for (let i = 0; i < rows.length; i++) {
      if (placements[next] === i) {
        next += 6;
        continue;
      }

      const x = required(input[start + 3 * i]),
        y = required(input[start + 3 * i + 1]);
      if (x < 0 || y < 0 || x > width || y > height) continue;
      const [u, v] = placeLabel(x, y, width, height, controls, reserved, 14, 30);
      const nearby = bins.find(
        (b) => (b.u - u) ** 2 + (b.v - v) ** 2 < 27 ** 2 || (b.x - x) ** 2 + (b.y - y) ** 2 < 25 ** 2,
      );
      const row = entry(rows, i);
      if (nearby) nearby.rows.push(row);
      else if (
        u >= 14 &&
        v >= 14 &&
        u <= width - 14 &&
        v <= height - 14 &&
        !controls.some(([l, r, t, b]) => u >= l && u <= r && v >= t && v <= b) &&
        !reserved.some(([a, b]) => (u - a) ** 2 + (v - b) ** 2 < 30 ** 2)
      )
        bins.push({ u, v, x, y, rows: [row], connector: true });
    }
  }

  return bins;
}

export function layoutScene<R extends Point>(
  rows: R[],
  project: Project<R>,
  width: number,
  height: number,
  reserved?: Pixel[],
  zoom?: number,
  controls?: number[][],
) {
  // The scene already projects the height of the object. Only flat map
  // markers need extra lift to expose the footprint underneath.
  const bins = layoutPoints(rows, project, width, height, reserved, zoom, controls, undefined, true);
  for (const bin of bins) {
    if (!bin.connector || (bin.x === bin.u && bin.y === bin.v)) continue;
    if (reserved?.some(([x, y]) => segmentDistance(bin.u, bin.v, bin.x, bin.y, x, y) < 16 ** 2)) bin.connector = false;
  }

  return bins;
}

function segmentDistance(a: number, b: number, c: number, d: number, x: number, y: number) {
  const u = c - a,
    v = d - b;
  const k = Math.max(0, Math.min(1, ((x - a) * u + (y - b) * v) / (u * u + v * v || 1)));

  return (x - a - k * u) ** 2 + (y - b - k * v) ** 2;
}

export function reliefHit<T extends { x: number; y: number; radius?: number; anchor?: Pixel | null }>(
  targets: T[],
  x: number,
  y: number,
): T | undefined {
  let nearest,
    best = Infinity;
  // Give visible icons priority over the thin lines underneath them.
  for (const pin of targets) {
    const d = (pin.x - x) ** 2 + (pin.y - y) ** 2;
    if (d <= (pin.radius ?? 18) ** 2 && d <= best) {
      nearest = pin;
      best = d;
    }
  }

  if (nearest) return nearest;
  for (const pin of targets) {
    if (!pin.anchor) continue;
    const d = segmentDistance(pin.x, pin.y, ...pin.anchor, x, y);
    if (d < 8 ** 2 && d < best) {
      nearest = pin;
      best = d;
    }
  }

  return nearest;
}

const glyphs: Record<string, string> = {
  chest: 'M-7 -2Q-7 -6 -3 -6H3Q7 -6 7 -2V5H-7ZM-7 -1H7M-1 -1V1H1V-1',
  box: 'M-6 -5H6V6H-6ZM-6 -5L6 6M6 -5L-6 6',
  Book: 'M0 -4Q-4 -7 -7 -5V5Q-4 3 0 6Q4 3 7 5V-5Q4 -7 0 -4V6',
  Bottle: 'M-2 -7H2M-1.5 -7V-3C-10 3 -3 7 0 6C3 7 10 3 1.5 -3V-7M-4 1H4',
  Bandage: 'M-2 -6H2V-2H6V2H2V6H-2V2H-6V-2H-2Z',
  Shield: 'M-6 -4L0 -7L6 -4V0Q5 5 0 7Q-5 5 -6 0Z',
  Coin: 'M-6 0A6 6 0 1 0 6 0A6 6 0 1 0 -6 0M-1 -1H1V1H-1Z',
  Weapon: 'M-5 5L5 -5L6 -7L3 -6L-4 1M-6 0L0 6M-6 6L-3 3',
  Crowbar: 'M-5 6L3 -5Q6 -7 6 -3L5 -2',
  RepairKit: 'M-6 -3H6V5H-6ZM-3 -3V-6H3V-3M-6 0H6M0 -1V2',
  Lamp: 'M-5 5H5L4 -3H-4ZM-5 -3H5M-2 -4Q0 -9 2 -4M0 0V2',
  HandItem: 'M-6 -3L0 -6L6 -3V3L0 6L-6 3ZM-6 -3L0 0L6 -3M0 0V6',
  item: 'M0 -7L5 -1L0 7L-5 -1ZM-5 -1H5',
};

const icons: Map<string, Path2D> = new Map();

// Keep one sheet per drawing context. A cell represents a visual style,
// never an item identifier or a location, so nearby pins share the same pixels.
type Context = CanvasRenderingContext2D;
type Sheet = { ratio: number; size: number; ctx: Context; cells: Map<string, Pixel> };

// A busy desktop view can need over 64 styles. Bound the sheet at 144
// cells and recycle a single slot when a new cluster count appears.
const columns = 12;
const sheets: WeakMap<Context, Sheet> = new WeakMap();

function glyphFor(group: number, kind: string, name: string) {
  if (group === 7) return /chest/i.test(name) ? 'chest' : 'box';
  if ((group === 15 || group === 11) && kind === 'Note') return 'Book';
  if (group === 15 && kind === 'Diary') return 'Book';
  if (group === 15 && kind === 'SurgicalKit') return 'Bandage';
  if (group === 15) return Object.hasOwn(glyphs, kind) ? kind : 'item';

  return null;
}

export function markerPath([group, , , , , , , kind, name]: Row) {
  const glyph = glyphFor(group, kind, name);

  return glyph ? glyphs[glyph] : null;
}

function drawGlyph(
  g: Context,
  color: string,
  symbol: string,
  id: string | null,
  possible: number | undefined,
  count: number,
) {
  const multi = count > 1;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineCap = g.lineJoin = 'round';
  g.fillStyle = '#0d1a20';
  g.strokeStyle = color;
  g.beginPath();
  g.arc(0, 0, multi ? 12 : 10.5, 0, 7);
  g.fill();
  if (possible) g.setLineDash([3, 2]);
  g.lineWidth = 1.7;
  g.stroke();
  g.setLineDash([]);
  g.fillStyle = color;
  if (multi) {
    g.font = 'bold 12px system-ui';
    g.fillText(String(count), 0, 0.5);
    g.beginPath();
    g.arc(8, -9, 3.7, 0, 7);
    g.fill();
  } else if (id) {
    let path = icons.get(id);
    if (!path) {
      path = new Path2D(glyphs[id] || glyphs.item);
      icons.set(id, path);
    }

    g.lineWidth = 1.5;
    g.stroke(path);
  } else {
    g.font = 'bold 13px system-ui';
    g.fillText(symbol, 0, 0.5);
  }
}

function sheetFor(g: Context) {
  const ratio = g.getTransform().a;
  const size = 2 * Math.ceil(15 * ratio);
  let sheet = sheets.get(g);
  if (!sheet || sheet.ratio !== ratio) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size * columns;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Error('Marker canvas unavailable');
    sheet = { ratio, size, ctx, cells: new Map() };
    sheets.set(g, sheet);
  }

  return sheet;
}

export type Marker = Row | [group: number];

export function paintPoints(g: Context, bins: Bin<Marker>[], groups: string[][]) {
  if (!bins.length) return;
  g.save();
  g.lineJoin = 'round';
  g.lineCap = 'round';
  for (const { x, y, u, v, connector } of bins) {
    if (x === u && y === v) continue;
    if (!connector) continue;
    g.strokeStyle = '#152326de';
    g.lineWidth = 2.6;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(u, v);
    g.stroke();
    g.strokeStyle = '#e9d09c';
    g.lineWidth = 1;
    g.stroke();
    g.fillStyle = '#182729';
    g.beginPath();
    g.arc(x, y, 2.2, 0, 7);
    g.fill();
  }

  const { ctx, ratio, size, cells } = sheetFor(g);
  // Prepare each batch before sampling the sheet. Alternating writes and
  // drawImage forces the browser to snapshot the same canvas repeatedly.
  // Move hits to the back so no pending slot can be recycled within a batch.
  const capacity = columns * columns;
  const pending: Pixel[] = [];
  for (let start = 0; start < bins.length; start += capacity) {
    const end = Math.min(start + capacity, bins.length);
    pending.length = 0;
    for (let i = start; i < end; i++) {
      const { rows } = entry(bins, i);
      const [j, , , , , possible, , kind, name] = entry(rows, 0);
      const [, color, symbol] = entry(groups, j);
      if (color === undefined || symbol === undefined) throw RangeError('Incomplete marker style');
      const id = glyphFor(j, kind ?? '', name ?? '');
      const key = [j, color, rows.length > 1 ? rows.length : id || symbol, !!possible].join('/');
      let cell = cells.get(key);
      if (cell === undefined) {
        if (cells.size === capacity) {
          const oldest = cells.entries().next().value;
          if (!oldest) throw Error('Missing marker cell');
          cells.delete(oldest[0]);
          cell = oldest[1];
          ctx.resetTransform();
          ctx.clearRect(cell[0], cell[1], size, size);
        } else {
          cell = [(cells.size % columns) * size, Math.floor(cells.size / columns) * size];
        }
        const [dx, dy] = cell;
        ctx.setTransform(ratio, 0, 0, ratio, dx + size / 2, dy + size / 2);
        drawGlyph(ctx, color, symbol, id, possible, rows.length);
      } else cells.delete(key);
      cells.set(key, cell);
      pending.push(cell);
    }
    for (let i = start; i < end; i++) {
      const { u, v } = entry(bins, i);
      const cell = entry(pending, i - start);
      const left = Math.round(u * ratio) - size / 2,
        top = Math.round(v * ratio) - size / 2;
      g.drawImage(ctx.canvas, cell[0], cell[1], size, size, left / ratio, top / ratio, size / ratio, size / ratio);
    }
  }

  g.restore();
}
