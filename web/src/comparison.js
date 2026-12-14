// Catalog coordinates are X, Z, height. Measurements use unexaggerated metres.
/**
 * @typedef {[unknown, number, number, number, ...unknown[]]} LocationRow
 * @typedef {[x: number, y: number]} Pixel
 * @typedef {{ u: number, v: number, h: number }} Pin
 * @typedef {(message: string) => string} Translate
 */
/**
 * @param {LocationRow} a
 * @param {LocationRow} b
 */
export function measureLink(a, b) {
  const x = b[1] - a[1],
    z = b[2] - a[2],
    rise = b[3] - a[3];

  return {
    distance: Math.hypot(x, z, rise),
    rise,
    direction: x || z ? (Math.round((Math.atan2(x, -z) * 4) / Math.PI) + 8) % 8 : null,
  };
}

/**
 * @param {LocationRow} a
 * @param {LocationRow} b
 * @param {Translate} tr
 * @param {string[]} compass
 */
export function describeLink(a, b, tr, compass) {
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
/**
 * @param {LocationRow} a
 * @param {LocationRow} b
 * @param {number} w
 * @param {number} h
 * @param {number} yaw
 * @param {number} pitch
 * @param {number} stretch
 */
export function pairView(a, b, w, h, yaw, pitch, stretch) {
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  const dx = b[1] - a[1],
    dz = b[2] - a[2];
  const offset = ((a[3] + b[3]) * 0.5 * stretch) / Math.tan(pitch);
  const width = Math.abs(dx * c - dz * s);
  const height = Math.abs(
    (dx * s + dz * c) * Math.sin(pitch) - (b[3] - a[3]) * stretch * Math.cos(pitch),
  );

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

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {Pixel} a
 * @param {Pixel} b
 */
export function connection(ctx, a, b) {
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
/**
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @param {number[][]} rects
 * @param {ReadonlyArray<[x:number, y:number, step?:number]>} labels
 * @param {number} margin
 * @param {number} gap
 * @returns {Pixel}
 */
export function placeLabel(x, y, w, h, rects, labels, margin, gap) {
  /**
   * @param {number} a
   * @param {number} b
   */
  const free = (a, b) =>
    a >= margin &&
    b >= margin &&
    a <= w - margin &&
    b <= h - margin &&
    !rects.some(([l, r, t, d]) => a >= l && a <= r && b >= t && b <= d) &&
    !labels.some(([u, v]) => (a - u) ** 2 + (b - v) ** 2 < gap * gap);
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
    /** @type {Pixel} */
    label = [x, y];
  for (const a of xs)
    for (const b of ys) {
      const d = (a - x) ** 2 + (b - y) ** 2;
      if (d < best && free(a, b)) {
        best = d;
        label = [a, b];
      }
    }

  return label;
}

// Preserve left/right order even when A is to the right of B.
/**
 * @param {Pixel[]} ends
 * @param {number} w
 * @param {number} h
 * @param {number[][]} controls
 */
export function placePair(ends, w, h, controls) {
  const [[ax, ay], [bx, by]] = ends;
  const spread = Math.hypot(ax - bx, ay - by) < 48 ? (ax <= bx ? 26 : -26) : 0;
  // The relief toolbar rectangles already include 14 px for normal markers.
  const rects = controls.map(([l, r, t, d]) => [l - 8, r + 8, t - 8, d + 8]);
  /** @type {Pixel[]} */
  const labels = [];
  for (const [i, [u, v]] of ends.entries()) {
    const x = u + (i ? spread : -spread);
    // Offscreen endpoints must stay offscreen when the user pans.
    labels.push(
      u < 0 || v < 0 || u > w || v > h ? [u, v] : placeLabel(x, v, w, h, rects, labels, 22, 48),
    );
  }

  return labels;
}

// Lines always terminate at the original world coordinates. Only the
// labels and their tap targets move to avoid each other and the toolbar.
/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {Pin} a
 * @param {Pin} b
 * @param {(x: number, z: number, height: number) => Pixel} project
 * @param {{ x: number, y: number, items: Pin[], radius?: number }[]} targets
 * @param {Pixel[]} labels
 */
export function drawPair(ctx, a, b, project, targets, labels) {
  const ends = [a, b].map((p) => project(p.u, p.v, p.h));
  connection(ctx, ends[0], ends[1]);
  for (const [i, [x, y]] of labels.entries()) {
    if (x !== ends[i][0] || y !== ends[i][1]) connection(ctx, ends[i], [x, y]);
  }

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 15px system-ui';
  for (const [i, point] of [a, b].entries()) {
    const [x, y] = labels[i];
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

/**
 * @param {number} y
 * @param {Translate} tr
 */
export function elevation(y, tr) {
  if (!Number.isFinite(y) || Math.abs(y) < 0.05) return '';

  return tr('Height') + ' ' + (y < 0 ? '−' : '+') + Math.abs(y).toFixed(1) + tr(' m');
}

/**
 * @param {{ x: number, y: number, z: number, hero?: boolean, step?: number, title: string }} p
 * @param {number} tier
 * @param {{tier: number, point: number[], y: number} | null | undefined} live
 * @param {string | undefined} category
 * @param {string | undefined} flag
 * @param {Translate} tr
 */
export function markerSummary(p, tier, live, category, flag, tr) {
  const { x, y, z } = p;
  const near =
    !p.hero &&
    live?.tier === tier + 1 &&
    [x, y, z, live.point?.[0], live.y, live.point?.[1]].every(Number.isFinite);
  const label = p.step != null ? tr('Route step') + ' ' + (p.step + 1) : category;

  return [
    label !== p.title && label !== flag ? label : '',
    flag,
    near
      ? tr('From hero') +
        ' ' +
        Math.hypot(x - live.point[0], y - live.y, z - live.point[1]).toFixed(1) +
        tr(' m')
      : '',
    elevation(y, tr),
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * @template {{u: number, v: number}} Badge
 * @param {Badge[]} badges
 * @param {number} x
 * @param {number} y
 * @param {number} radius
 */
export function closestBadge(badges, x, y, radius) {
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
