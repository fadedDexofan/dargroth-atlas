// Catalog coordinates are X, Z, height. Measurements use unexaggerated metres.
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

// Keep the actual attachment points even when two objects share a projection.
export function drawPair(ctx, a, b, project, targets) {
  const ends = [a, b].map((p) => project(p.u, p.v, p.h));
  connection(ctx, ...ends);
  const close = Math.hypot(ends[0][0] - ends[1][0], ends[0][1] - ends[1][1]) < 48;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 15px system-ui';
  for (const [i, point] of [a, b].entries()) {
    const [u, y] = ends[i],
      x = u + (close ? (i ? 26 : -26) : 0);
    const color = i ? '#7ce7cf' : '#ffd488';
    if (close) connection(ctx, [u, y], [x, y]);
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

export function elevation(y, tr) {
  if (!Number.isFinite(y) || Math.abs(y) < 0.05) return '';

  return tr('Height') + ' ' + (y < 0 ? '−' : '+') + Math.abs(y).toFixed(1) + tr(' m');
}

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
