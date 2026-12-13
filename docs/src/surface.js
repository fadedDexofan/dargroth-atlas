import { createCore } from './interiors.js';

// Orthographic depth buffer. The same depth serves rendering and picking,
// including on WebViews without WebGL. Coordinates in metres: right, down, Y.
export function terrain(data, mask, survey, props = []) {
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

  const propStart = faces.length;
  for (const [kind, x, z, y, w, d, h, angle] of props) {
    const a = (angle * Math.PI) / 180,
      cos = Math.cos(a),
      sin = Math.sin(a);

    // Build small, oriented solids from collider centres, extents and rotations.
    function box(u, v, bottom, width, depth, height, material) {
      const k = xyz.length / 3;
      for (const level of [bottom, bottom + height]) {
        for (const [du, dv] of [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ]) {
          const i = u + (du * width) / 2,
            j = v + (dv * depth) / 2;
          point(x + i * cos - j * sin, z + i * sin + j * cos, y + level);
        }
      }

      for (let i = 0; i < 4; i++) {
        const q = k + i,
          b = k + ((i + 1) % 4);
        faces.push(q, b, b + 4, material + 1, q, b + 4, q + 4, material + 1);
      }

      faces.push(k + 4, k + 5, k + 6, material, k + 4, k + 6, k + 7, material);
    }

    if (kind === 'table' || kind === 'seat') {
      const top = Math.min(h, 12);
      box(0, 0, h - top, w, d, top, 5);
      for (const u of [-0.38, 0.38])
        for (const v of [-0.38, 0.38]) {
          const base = Math.max(-95, Math.min(-y, 0));
          box(w * u, d * v, base, 8, 8, h - top - base, 5);
        }
    } else if (kind === 'bed') {
      box(0, 0, 0, w, d, h, 9);
      box(0, -0.32 * d, h, 0.76 * w, d * 0.24, 6, 11);
    } else if (kind === 'chest' || kind === 'safe' || kind === 'jewel') {
      box(0, 0, 0, w, d, h, 7);
      for (const t of [-0.3, 0.3]) box(0, d * t, h, w + 1, d * 0.085, 3, 13);
    } else {
      box(0, 0, 0, w, d, h, kind === 'statue' ? 15 : 5);
    }
  }

  return {
    xyz: Float32Array.from(xyz),
    faces: Uint32Array.from(faces),
    floorCount,
    wallStart,
    propStart,
  };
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

const materials = [
  0,
  tint(215, 153, 88),
  tint(50, 76, 82),
  tint(129, 159, 158),
  tint(201, 182, 147),
  tint(167, 119, 76),
  tint(100, 66, 44),
  tint(197, 108, 47),
  tint(117, 61, 35),
  tint(99, 143, 139),
  tint(64, 92, 91),
  tint(235, 224, 198),
  tint(181, 164, 139),
  tint(255, 207, 121),
  tint(146, 96, 55),
  tint(144, 151, 144),
  tint(83, 92, 89),
];

function shade(rgb, f) {
  return (
    ((rgb & 255) * f) |
    0 |
    ((((rgb >> 8) & 255) * f) << 8) |
    ((((rgb >> 16) & 255) * f) << 16) |
    0xff000000
  );
}

// Scratch space follows the open tier. Closing the view releases its model.
// Each picker is valid until the next draw of this model.
const buffers = new WeakMap();

export function raster(ctx, model, view, cut, walls, furniture = true) {
  const { xyz, faces, wallStart, propStart } = model;
  const { width: w, height: h } = ctx.canvas;
  const { X, Y, cos, sin, tilt, rise, stretch, scale, ox, oy } = view;
  const detailScale = view.detailScale ?? scale;
  let pool = buffers.get(model);
  if (!pool) {
    pool = { core: createCore(), screen: new Float32Array(xyz.length) };
    buffers.set(model, pool);
  }

  const { core, screen } = pool;
  const rampPtr = core.begin_frame(
    w,
    h,
    cut,
    scale,
    detailScale,
    stretch,
    tilt,
    rise,
    cos,
    sin,
    X,
    Y,
    ox,
    oy,
  );
  if (pool.rampPtr !== rampPtr) {
    new Uint32Array(core.memory.buffer, rampPtr, ramp.length).set(ramp);
    pool.rampPtr = rampPtr;
  }

  for (let i = 0; i < xyz.length; i += 3) {
    const u = xyz[i] - ox,
      v = xyz[i + 1] - oy,
      height = xyz[i + 2] * stretch;
    const t = u * sin + v * cos;
    screen[i] = X + scale * (u * cos - v * sin);
    screen[i + 1] = Y + scale * (t * tilt - height * rise);
    screen[i + 2] = t * rise + height * tilt;
  }

  const end = furniture ? faces.length : propStart;
  for (let i = 0; i < end; i += 4) {
    if (!walls && i >= wallStart && i < propStart) {
      i = propStart - 4;
      continue;
    }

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
    if (
      (ax < 0 && bx < 0 && cx < 0) ||
      (ay < 0 && by < 0 && cy < 0) ||
      (ax >= w && bx >= w && cx >= w) ||
      (ay >= h && by >= h && cy >= h)
    )
      continue;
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
    const side = kind === 2 || (kind >= 6 && kind % 2 === 0);
    const light = side ? 0.68 + 0.32 * Math.abs((bx - ax) / (Math.hypot(bx - ax, by - ay) || 1)) : 1;
    const solid = side ? shade(materials[kind], light) : materials[kind];
    const slant =
      kind === 0 ? Math.max(0.72, 1 - 0.24 * Math.abs(ux * (hb - ha) + vx * (hc - ha)) * scale) : 1;
    core.triangle(
      left,
      right,
      top,
      bottom,
      ax,
      ay,
      ux,
      uy,
      vx,
      vy,
      za,
      zb,
      zc,
      ha,
      hb,
      hc,
      kind,
      solid,
      slant,
    );
  }

  const pixels = new Uint8ClampedArray(core.memory.buffer, core.finish_frame(), w * h * 4);
  const depth = new Float32Array(core.memory.buffer, core.depth_buffer(), w * h);
  // ImageData can directly wrap the WASM colour buffer in a browser.
  if (typeof ImageData !== 'undefined') ctx.putImageData(new ImageData(pixels, w, h), 0, 0);
  else {
    const image = ctx.createImageData(w, h);
    image.data.set(pixels);
    ctx.putImageData(image, 0, 0);
  }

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
