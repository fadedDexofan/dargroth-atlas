import { entry } from './entry.js';

export type Rect = [left: number, right: number, top: number, bottom: number];
// Catalog coordinates are X, Z, height. Measurements use unexaggerated metres.
type LocationRow = [unknown, number, number, number, ...unknown[]];
export type Pixel = [x: number, y: number];
export type Pin = { u: number; v: number; h: number };
type Translate = (message: string) => string;

export function measureLink(a: LocationRow, b: LocationRow) {
  const x = b[1] - a[1],
    z = b[2] - a[2],
    rise = b[3] - a[3];

  return {
    distance: Math.hypot(x, z, rise),
    rise,
    direction: x || z ? (Math.round((Math.atan2(x, -z) * 4) / Math.PI) + 8) % 8 : null,
  };
}

export function describeLink(a: LocationRow, b: LocationRow, tr: Translate, compass: string[]) {
  const { distance, rise, direction } = measureLink(a, b);
  const dy = Math.round(rise * 10) / 10;

  return [
    direction == null ? '' : compass[direction],
    distance.toFixed(1) + tr(' m'),
    dy ? (dy > 0 ? '↑ ' : '↓ ') + Math.abs(dy).toFixed(1) + tr(' m') : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

// Invert the relief projection at the pair midpoint, then fit its projected span.
export function pairView(
  a: LocationRow,
  b: LocationRow,
  w: number,
  h: number,
  yaw: number,
  pitch: number,
  stretch: number,
) {
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  const dx = b[1] - a[1],
    dz = b[2] - a[2];
  const offset = ((a[3] + b[3]) * 0.5 * stretch) / Math.tan(pitch);
  const width = Math.abs(dx * c - dz * s);
  const height = Math.abs((dx * s + dz * c) * Math.sin(pitch) - (b[3] - a[3]) * stretch * Math.cos(pitch));

  return {
    ox: (a[1] + b[1]) * 0.5 - offset * s,
    oy: (a[2] + b[2]) * 0.5 - offset * c,
    scale: Math.min(
      75,
      Math.max(1, w - 174) / Math.max(0.001, width),
      Math.max(1, h - Math.min(182, h * 0.78)) / Math.max(0.001, height),
    ),
  };
}

export function selectionRing(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.beginPath();
  ctx.arc(x, y, 17, 0, Math.PI * 2);
  ctx.strokeStyle = '#142631';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.strokeStyle = '#ffedbc';
  ctx.lineWidth = 2;
  ctx.stroke();
}

export function connection(ctx: CanvasRenderingContext2D, a: Pixel, b: Pixel) {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(...a);
  ctx.lineTo(...b);
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#0a191fde';
  ctx.stroke();
  ctx.setLineDash([6, 5]);
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#ffe4a5';
  ctx.stroke();
  ctx.restore();
}

// Rectangles already include the radius of the tap target. Seek the nearest
// free edge, also considering intersections with other labels and controls.
export function placeLabel(
  x: number,
  y: number,
  w: number,
  h: number,
  rects: Rect[],
  labels: ReadonlyArray<[x: number, y: number, step?: number]>,
  margin: number,
  gap: number,
): Pixel {
  const free = (a: number, b: number) => {
    if (!(a >= margin && b >= margin && a <= w - margin && b <= h - margin)) return false;
    for (const r of rects) {
      if (a >= r[0] && a <= r[1] && b >= r[2] && b <= r[3]) return false;
    }
    for (const p of labels) {
      if ((a - p[0]) ** 2 + (b - p[1]) ** 2 < gap * gap) return false;
    }
    return true;
  };
  if (free(x, y)) return [x, y];

  const xs = [x, margin, w - margin],
    ys = [y, margin, h - margin];
  for (const [l, r, t, d] of rects) {
    xs.push(l - 1, r + 1);
    ys.push(t - 1, d + 1);
  }

  for (const [u, v] of labels) {
    xs.push(u - gap, u + gap);
    ys.push(v - gap, v + gap);
  }

  let best = Infinity,
    label: Pixel = [x, y];
  for (const a of xs) {
    // No Y can improve this column's lower bound. Keep the first match on ties.
    const dx = (a - x) ** 2;
    if (a < margin || a > w - margin || dx >= best) continue;
    for (const b of ys) {
      const d = dx + (b - y) ** 2;
      if (d < best && free(a, b)) {
        best = d;
        label = [a, b];
      }
    }
  }

  return label;
}

// Preserve left/right order even when A is to the right of B.
export function placePair(ends: Pixel[], w: number, h: number, controls: Rect[]) {
  const [ax, ay] = entry(ends, 0);
  const [bx, by] = entry(ends, 1);
  const spread = Math.hypot(ax - bx, ay - by) < 48 ? (ax <= bx ? 26 : -26) : 0;
  // The relief toolbar rectangles already include 14 px for normal markers.
  const rects: Rect[] = controls.map(([l, r, t, d]) => [l - 8, r + 8, t - 8, d + 8]);

  const labels: Pixel[] = [];
  for (const [i, [u, v]] of ends.entries()) {
    const x = u + (i ? spread : -spread);
    // Offscreen endpoints must stay offscreen when the user pans.
    labels.push(u < 0 || v < 0 || u > w || v > h ? [u, v] : placeLabel(x, v, w, h, rects, labels, 22, 48));
  }

  return labels;
}

// Lines always terminate at the original world coordinates. Only the
// labels and their tap targets move to avoid each other and the toolbar.
export function drawPair(
  ctx: CanvasRenderingContext2D,
  a: Pin,
  b: Pin,
  project: (x: number, z: number, height: number) => Pixel,
  targets: { x: number; y: number; items: Pin[]; radius?: number }[],
  labels: Pixel[],
  paintMarkers?: () => void,
) {
  const ends: [Pixel, Pixel] = [project(a.u, a.v, a.h), project(b.u, b.v, b.h)];
  connection(ctx, ends[0], ends[1]);
  for (const [i, point] of ends.entries()) {
    const label = entry(labels, i);
    if (label[0] !== point[0] || label[1] !== point[1]) connection(ctx, point, label);
  }

  paintMarkers?.();
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 15px system-ui';
  for (const [i, point] of [a, b].entries()) {
    const [x, y] = entry(labels, i);
    const color = i ? '#7ce7cf' : '#ffd488';
    ctx.beginPath();
    ctx.arc(x, y, 17, 0, Math.PI * 2);
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#0a191f';
    ctx.fillStyle = color;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#0b2329';
    ctx.fillText(i ? 'B' : 'A', x, y);
    targets.push({ x, y, items: [point], radius: 22 });
  }

  ctx.restore();
}

export function elevation(y: number, tr: Translate) {
  if (!Number.isFinite(y) || Math.abs(y) < 0.05) return '';

  return tr('Height') + ' ' + (y < 0 ? '−' : '+') + Math.abs(y).toFixed(1) + tr(' m');
}

export function markerSummary(
  p: { x: number; y: number; z: number; hero?: boolean; step?: number; title: string },
  tier: number,
  live: { tier: number; point: number[]; y: number } | null | undefined,
  category: string | undefined,
  flag: string | undefined,
  tr: Translate,
) {
  const { x, y, z } = p;
  const heroX = live?.point?.[0],
    heroZ = live?.point?.[1];
  const near =
    !p.hero &&
    live?.tier === tier + 1 &&
    heroX !== undefined &&
    heroZ !== undefined &&
    [x, y, z, heroX, live.y, heroZ].every(Number.isFinite);
  const label = p.step != null ? tr('Route step') + ' ' + (p.step + 1) : category;

  return [
    label !== p.title && label !== flag ? label : '',
    flag,
    near ? tr('From hero') + ' ' + Math.hypot(x - heroX, y - live.y, z - heroZ).toFixed(1) + tr(' m') : '',
    elevation(y, tr),
  ]
    .filter(Boolean)
    .join(' · ');
}

export function closestBadge<Badge extends { u: number; v: number }>(
  badges: Badge[],
  x: number,
  y: number,
  radius: number,
) {
  let closest,
    best = radius * radius;
  for (const b of badges) {
    const d = (x - b.u) ** 2 + (y - b.v) ** 2;
    if (d < best) {
      closest = b;
      best = d;
    }
  }

  return closest;
}

// One frame, in paint order. The caller appends steps, clusters and notes to
// the same list. Index only when another badge actually needs a space.
export function badgeProximity(points: readonly Pixel[], width: number) {
  const stride = Math.ceil(width / 32) + 2;
  // Most collisions in a crowded view are in the candidate's own cell.
  const neighbors = [0, -1, 1, -stride, stride, -stride - 1, -stride + 1, stride - 1, stride + 1];
  let indexed = 0;
  let cells: Map<number, Pixel[]> | undefined;

  function near(list: readonly Pixel[], x: number, y: number, radius: number) {
    for (const point of list) {
      const dx = x - point[0],
        dy = y - point[1];
      // Most probes land well inside another badge. At the outer CSS pixel,
      // keep hypot's rounding so a near-tie cannot shift the next label.
      if (
        Math.abs(dx) < radius &&
        Math.abs(dy) < radius &&
        (dx * dx + dy * dy < (radius - 1) ** 2 || Math.hypot(dx, dy) < radius)
      )
        return true;
    }
    return false;
  }

  return (x: number, y: number, radius: 15 | 31) => {
    if (points.length < 32) return near(points, x, y, radius);

    cells ??= new Map();
    while (indexed < points.length) {
      const point = entry(points, indexed++);
      const key = Math.floor(point[0] / 32) + stride * Math.floor(point[1] / 32);
      const cell = cells.get(key);
      if (cell) cell.push(point);
      else cells.set(key, [point]);
    }

    // Both clearance radii fit within one cell in every direction.
    const center = Math.floor(x / 32) + stride * Math.floor(y / 32);
    for (const offset of neighbors) {
      const cell = cells.get(center + offset);
      if (cell && near(cell, x, y, radius)) return true;
    }
    return false;
  };
}
