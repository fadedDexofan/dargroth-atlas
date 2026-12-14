// World space is X right, Y up, Z south. Look along -Z at yaw zero.
/**
 * @param {number} yaw
 * @param {number} pitch
 * @param {number} side
 * @param {number} forward
 * @param {number} rise
 * @param {number} length
 * @returns {[x: number, y: number, z: number]}
 */
export function flyDelta(yaw, pitch, side, forward, rise, length) {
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
/**
 * @param {number} height
 * @param {number} distance
 */
export function sceneScale(height, distance) {
  return height / (2 * Math.tan((fov * Math.PI) / 360) * distance);
}

// Orthographic relief uses the same height projection for terrain and pins.
/**
 * @typedef {{
 *   width: number, height: number, yaw: number, pitch: number, stretch: number,
 *   rows: ReadonlyArray<[group: number, x: number, z: number, y: number] | import('./map-layers.js').Row>,
 *   cut: number
 * }} TierView
 */
/**
 * @param {{ diagram?: ArrayLike<number>, xyz: ArrayLike<number>, floorCount: number }} model
 * @param {TierView} view
 */
export function fitTier(model, { width, height, yaw, pitch, stretch, rows, cut }) {
  const cos = Math.cos(yaw),
    sin = Math.sin(yaw);
  const vertical = stretch / Math.tan(pitch);
  let l = Infinity,
    r = -Infinity,
    t = Infinity,
    b = -Infinity;

  /**
   * @param {number} x
   * @param {number} z
   * @param {number} y
   */
  function include(x, z, y) {
    const u = x * cos - z * sin,
      v = x * sin + z * cos - y * vertical;
    l = Math.min(l, u);
    r = Math.max(r, u);
    t = Math.min(t, v);
    b = Math.max(b, v);
  }

  const xyz = model.diagram ?? model.xyz;
  for (let i = 0; i < model.floorCount; i += 3) include(xyz[i], xyz[i + 1], xyz[i + 2]);
  for (const [, x, z, y] of rows) if (y <= cut) include(x, z, y);

  return {
    ox: ((l + r) * cos + (t + b) * sin) / 2,
    oy: ((t + b) * cos - (l + r) * sin) / 2,
    scale: Math.min((width - 64) / (r - l), (height - 40) / ((b - t) * Math.sin(pitch) + 18)),
  };
}

// Assemble collision-derived proxies in spatial batches for frustum culling.
/**
 * @typedef {[x: number, y: number, z: number, w: number, h: number, d: number]} Box
 * @typedef {{ xyz: number[], indices: number[], material: number }} FurnitureBatch
 */
/** @param {{ shapes: [string, Box[]][], instances: number[][] }} model */
export function furnitureBatches({ shapes, instances }) {
  /** @type {Map<string, FurnitureBatch>} */
  const batches = new Map();
  for (const [id, ...m] of instances) {
    const [kind, parts] = shapes[id];
    const cell = [Math.floor(m[3] / 16000), Math.floor(m[11] / 16000)];

    /**
     * @param {Box} box
     * @param {number} material
     */
    function solid(box, material, round = false) {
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
          for (let j = 0; j < 12; j += 4)
            xyz.push((m[j] * a + m[j + 1] * b + m[j + 2] * c + m[j + 3]) / 1000);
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
          for (const b of [-1, 1])
            solid([x + a * (w / 2 - 5), y - 4, z + b * (d / 2 - 5), 7, h - 8, 7], 4);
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

/**
 * @param {number[]} point
 * @param {number} u
 * @param {number} v
 */
export function miniTarget([x, y, z], u, v) {
  if (Math.hypot(u - 0.5, v - 0.5) > 0.5) return null;

  return { x: x + (u - 0.5) * miniSpan, y, z: z + (v - 0.5) * miniSpan };
}
