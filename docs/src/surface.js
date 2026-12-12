// Orthographic depth buffer. The same depth serves rendering and picking,
// including on WebViews without WebGL. Coordinates in metres: right, down, Y.
export function terrain(data, mask, survey) {
  const xyz = [],
    faces = [];
  function point(u, v, h) {
    xyz.push(u / 100, v / 100, h / 100);
    return xyz.length / 3 - 1;
  }
  function polygon(xy, h, ys, kind) {
    const base = xyz.length / 3;
    for (let j = 0; j < xy.length; j += 2) {
      const i = point(xy[j], xy[j + 1], ys?.[j / 2] ?? h);
      if (i >= base + 2) faces.push(base, i - 1, i, kind);
    }
  }
  for (const i of mask) {
    const clipped = survey.clip[i];
    if (clipped) {
      for (let j = 0; j < clipped.length; j += 9) {
        const start = xyz.length / 3;
        for (let k = j; k < j + 9; k += 3) point(clipped[k], clipped[k + 1], clipped[k + 2]);
        faces.push(start, start + 1, start + 2, 0);
      }
      continue;
    }
    const [avg, , ...xy] = data[i];
    polygon(xy, avg, survey.slopes[i], 0);
  }
  const floorCount = xyz.length;
  for (const [h, ...xy] of survey.stairs) polygon(xy, h, null, 1);
  const deckStart = xyz.length / 3;
  for (const ring of survey.tiles) {
    for (let j = 0; j < ring.length; j += 2) point(ring[j], ring[j + 1], 0);
  }
  for (let i = 0; i < survey.deck.length; i += 3) {
    for (let k = 0; k < 3; k++) faces.push(deckStart + survey.deck[i + k]);
    faces.push(4);
  }
  const wallStart = faces.length,
    start = xyz.length / 3;
  for (const ring of survey.walls) {
    const base = xyz.length / 3;
    for (let i = 0; i < ring.length; i += 2) {
      const a = point(ring[i], ring[i + 1], 110);
      point(ring[i], ring[i + 1], 0);
      const b = i + 2 === ring.length ? base : a + 2;
      faces.push(a, b, b + 1, 2, a, b + 1, a + 1, 2);
    }
  }
  for (let i = 0; i < survey.caps.length; i += 3) {
    for (let k = 0; k < 3; k++) faces.push(start + survey.caps[i + k] * 2);
    faces.push(3);
  }
  return { xyz: Float32Array.from(xyz), faces: Uint32Array.from(faces), floorCount, wallStart };
}

function tint(r, g, b, f = 1) {
  return (
    (255 << 24) | (Math.min(255, b * f) << 16) | (Math.min(255, g * f) << 8) | Math.min(255, r * f)
  );
}
const ramp = Array.from({ length: 4001 }, (_, i) => {
  const h = (i - 2000) / 100;
  if (h < -1.6) return tint(115, 201, 211, Math.max(0.52, 1 + (h + 1.6) * 0.042));
  if (h > 1.6) return tint(249, 172, 83, Math.min(1.2, 1 + (h - 1.6) * 0.027));
  return tint(232, 216, 179, 1 + h * 0.052);
});

export function raster(ctx, model, view, cut, walls) {
  const { xyz, faces, wallStart } = model;
  const { width: w, height: h } = ctx.canvas;
  const { X, Y, cos, sin, tilt, rise, stretch, scale, ox, oy } = view;
  const pixels = ctx.createImageData(w, h),
    color = new Uint32Array(pixels.data.buffer);
  const depth = new Float32Array(w * h).fill(-Infinity);
  const screen = new Float32Array(xyz.length);
  for (let i = 0; i < xyz.length; i += 3) {
    const u = xyz[i] - ox,
      v = xyz[i + 1] - oy,
      height = xyz[i + 2] * stretch;
    const t = u * sin + v * cos;
    screen[i] = X + scale * (u * cos - v * sin);
    screen[i + 1] = Y + scale * (t * tilt - height * rise);
    screen[i + 2] = t * rise + height * tilt;
  }
  for (let i = 0; i < (walls ? faces.length : wallStart); i += 4) {
    const a = 3 * faces[i],
      b = 3 * faces[i + 1],
      c = 3 * faces[i + 2],
      kind = faces[i + 3];
    const ha = xyz[a + 2],
      hb = xyz[b + 2],
      hc = xyz[c + 2];
    if (Math.min(ha, hb, hc) > cut) continue;
    const ax = screen[a],
      ay = screen[a + 1],
      bx = screen[b],
      by = screen[b + 1],
      cx = screen[c],
      cy = screen[c + 1];
    const left = Math.max(0, Math.ceil(Math.min(ax, bx, cx))),
      right = Math.min(w - 1, Math.floor(Math.max(ax, bx, cx)));
    const top = Math.max(0, Math.ceil(Math.min(ay, by, cy))),
      bottom = Math.min(h - 1, Math.floor(Math.max(ay, by, cy)));
    if (left > right || top > bottom) continue;
    const det = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(det) < 1e-6) continue;
    const ux = (cy - ay) / det,
      uy = (ax - cx) / det,
      vx = (ay - by) / det,
      vy = (bx - ax) / det;
    const za = screen[a + 2],
      zb = screen[b + 2] - za,
      zc = screen[c + 2] - za;
    const solid =
      kind === 4
        ? tint(211, 193, 154)
        : kind === 3
          ? tint(116, 151, 152)
          : kind === 2
            ? tint(47, 77, 85, 1 + 0.23 * Math.abs((bx - ax) / (Math.hypot(bx - ax, by - ay) || 1)))
            : tint(209, 141, 77);
    for (let y = top; y <= bottom; y++) {
      let u = ux * (left - ax) + uy * (y - ay),
        v = vx * (left - ax) + vy * (y - ay);
      for (let x = left; x <= right; x++, u += ux, v += vx) {
        if (u < -1e-6 || v < -1e-6 || u + v > 1.000001) continue;
        const height = ha + u * (hb - ha) + v * (hc - ha);
        if (height > cut) continue;
        const j = y * w + x,
          z = za + u * zb + v * zc;
        if (z < depth[j]) continue;
        depth[j] = z;
        color[j] = kind
          ? solid
          : ramp[Math.min(4000, Math.max(0, Math.round(2000 + height * 100)))];
      }
    }
  }
  // A fine edge at depth breaks, never at internal triangle boundaries.
  if (scale > 4) {
    const delta = 0.16 * stretch + 1 / (scale * tilt);
    for (let i = w; i < depth.length; i++) {
      const d = depth[i];
      if (
        d !== -Infinity &&
        (Math.abs(d - depth[i - w]) > delta || Math.abs(d - depth[i - 1]) > delta)
      )
        color[i] = ((color[i] >>> 1) & 0x7f7f7f) + 0xff101a1c;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return null;
    x = Math.floor(x);
    y = Math.floor(y);
    const z = depth[y * w + x];
    if (!Number.isFinite(z)) return null;
    const u = (x - X) / scale,
      v = (y - Y) / scale,
      t = v * tilt + z * rise;
    return [ox + u * cos + t * sin, oy - u * sin + t * cos, (z * tilt - v * rise) / stretch];
  };
}
