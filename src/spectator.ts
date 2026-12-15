import { entry } from './entry.js';
import { isMatrix, transform, type Furniture, type Container } from './containers.js';
import type { Vec } from './interactions.js';
import type { Row } from './map-layers.js';
// World space is X right, Y up, Z south. Look along -Z at yaw zero.
export function flyDelta(
  yaw: number,
  pitch: number,
  side: number,
  forward: number,
  rise: number,
  length: number,
): [x: number, y: number, z: number] {
  const planar = forward * Math.cos(pitch);
  const dy = rise + forward * Math.sin(pitch);
  const gain = length / Math.max(1, Math.hypot(side, planar, dy));

  return [
    (side * Math.cos(yaw) + planar * Math.sin(yaw)) * gain,
    dy * gain,
    (side * Math.sin(yaw) - planar * Math.cos(yaw)) * gain,
  ];
}

export const fov = 68;

// CSS pixels per metre on a plane at the camera's focus distance.
export function sceneScale(height: number, distance: number) {
  return height / (2 * Math.tan((fov * Math.PI) / 360) * distance);
}

// Orthographic relief uses the same height projection for terrain and pins.
type TierView = {
  width: number;
  height: number;
  yaw: number;
  pitch: number;
  stretch: number;
  rows: ReadonlyArray<[group: number, x: number, z: number, y: number] | Row>;
  cut: number;
};

export function fitTier(
  model: { diagram?: ArrayLike<number>; xyz: ArrayLike<number>; floorCount: number },
  { width, height, yaw, pitch, stretch, rows, cut }: TierView,
) {
  const cos = Math.cos(yaw),
    sin = Math.sin(yaw);
  const vertical = stretch / Math.tan(pitch);
  let l = Infinity,
    r = -Infinity,
    t = Infinity,
    b = -Infinity;

  function include(x: number, z: number, y: number) {
    const u = x * cos - z * sin,
      v = x * sin + z * cos - y * vertical;
    l = Math.min(l, u);
    r = Math.max(r, u);
    t = Math.min(t, v);
    b = Math.max(b, v);
  }

  const xyz = model.diagram ?? model.xyz;
  for (let i = 0; i < model.floorCount; i += 3) include(entry(xyz, i), entry(xyz, i + 1), entry(xyz, i + 2));
  for (const [, x, z, y] of rows) if (y <= cut) include(x, z, y);

  return {
    ox: ((l + r) * cos + (t + b) * sin) / 2,
    oy: ((t + b) * cos - (l + r) * sin) / 2,
    scale: Math.min((width - 64) / (r - l), (height - 40) / ((b - t) * Math.sin(pitch) + 18)),
  };
}

// Assemble collision-derived proxies in spatial batches for frustum culling.
type Box = Container[3][number];
type FurnitureBatch = { xyz: number[]; indices: number[]; material: number };

export function furnitureBatches({ shapes, instances }: Furniture) {
  const batches: Map<string, FurnitureBatch> = new Map();
  for (const [id, ...values] of instances) {
    if (id === undefined || !isMatrix(values)) throw RangeError('Invalid furniture instance');
    const m = values;
    const [kind, parts] = entry(shapes, id);
    const cell = [Math.floor(m[3] / 16000), Math.floor(m[11] / 16000)];

    function solid(box: Box, material: number, round = false) {
      const key = [...cell, material].join();
      let batch = batches.get(key);
      if (!batch) {
        batch = { xyz: [], indices: [], material };
        batches.set(key, batch);
      }

      const { xyz, indices } = batch;
      const [x, y, z, w, h, d] = box,
        start = xyz.length / 3;
      const sides = round ? 10 : 4;
      for (const level of [-1, 1]) {
        for (let i = 0; i < sides; i++) {
          const angle = (i * 2 * Math.PI) / sides;
          const a = (x + w * 0.5 * (round ? Math.cos(angle) : i === 0 || i === 3 ? -1 : 1)) / 100;
          const b = (y + h * 0.5 * level) / 100;
          const c = (z + d * 0.5 * (round ? Math.sin(angle) : i < 2 ? -1 : 1)) / 100;
          xyz.push(...transform(m, a, b, c));
        }
      }

      for (let i = 0; i < sides; i++) {
        const a = start + i,
          b = start + ((i + 1) % sides);
        indices.push(a, b, b + sides, a, b + sides, a + sides);
        if (i > 0 && i + 1 < sides) indices.push(start, a, b, start + sides, b + sides, a + sides);
      }
    }

    for (const box of parts) {
      const [x, y, z, w, h, d] = box;
      if (kind === 'seat' && h > 32 && w > 30 && d > 30) {
        solid([x, y + h / 2 - 4, z, w, 8, d], 4);
        for (const a of [-1, 1])
          for (const b of [-1, 1]) solid([x + a * (w / 2 - 5), y - 4, z + b * (d / 2 - 5), 7, h - 8, 7], 4);
      } else if (kind === 'bucket') {
        solid(box, 4, true);
        for (const sign of [-1, 1]) solid([x, y + sign * h * 0.32, z, w + 1.4, 3, d + 1.4], 5, true);
      } else {
        solid(box, kind === 'rail' ? 5 : kind === 'book' ? 6 : 4);
        if (kind === 'chest' && w > 30 && h > 22 && d > 30) {
          for (const sign of [-1, 1]) solid([x, y, z + sign * d * 0.34, w + 1, h + 1, 3], 5);
        }
      }
    }
  }

  return batches.values();
}

// The HUD plan stays north-up as the camera turns. Inputs are CSS fractions.
export const miniSpan = 25;

export function miniTarget([x, y, z]: Vec, u: number, v: number) {
  if (Math.hypot(u - 0.5, v - 0.5) > 0.5) return null;

  return { x: x + (u - 0.5) * miniSpan, y, z: z + (v - 0.5) * miniSpan };
}

// Fit the floor vertices to a perspective camera. Nearer points need more
// space than equally distant points on the opposite side of the target.
export function orbitFit(
  { xyz, floorCount }: { xyz: ArrayLike<number>; floorCount: number },
  yaw: number,
  pitch: number,
  height: number,
  aspect: number,
  floors: readonly ArrayLike<number>[] = [],
) {
  const cos = Math.cos(yaw),
    sin = Math.sin(yaw),
    c = Math.cos(pitch),
    s = Math.sin(pitch);
  const ky = Math.tan((fov * Math.PI) / 360) * 0.9,
    kx = ky * aspect;
  let left = -Infinity,
    right = -Infinity,
    top = -Infinity,
    bottom = -Infinity;
  let front = -Infinity,
    back = Infinity;
  function include(x: number, z: number, altitude: number) {
    const y = altitude - height;
    const horizontal = x * cos + z * sin,
      along = z * cos - x * sin;
    const vertical = along * s + y * c,
      near = along * c - y * s;
    right = Math.max(right, near + horizontal / kx);
    left = Math.max(left, near - horizontal / kx);
    top = Math.max(top, near + vertical / ky);
    bottom = Math.max(bottom, near - vertical / ky);
    front = Math.max(front, along);
    back = Math.min(back, along);
  }
  for (let i = 0; i < floorCount; i += 3) include(entry(xyz, i), entry(xyz, i + 1), entry(xyz, i + 2));
  // Detached rooms can extend past navigation. World batches use X/Y/Z.
  for (const positions of floors) {
    for (let i = 0; i < positions.length; i += 3)
      include(entry(positions, i), entry(positions, i + 2), entry(positions, i + 1));
  }
  const u = ((right - left) * kx) / 2;
  const v = Math.min(front, Math.max(back, ((top - bottom) * ky) / (2 * s)));
  const distance = Math.max((right + left) / 2, top - (v * s) / ky, bottom + (v * s) / ky) - v * c;
  return { x: u * cos - v * sin, z: u * sin + v * cos, distance: Math.max(155, distance) };
}
