// World space is X right, Y up, Z south. Look along -Z at yaw zero.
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
export function sceneScale(height, distance) {
  return height / (2 * Math.tan((fov * Math.PI) / 360) * distance);
}

export function fitTier({ xyz, floorCount }, aspect) {
  const pitch = -1.14;
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (let i = 0; i < floorCount; i += 3) {
    left = Math.min(left, xyz[i]);
    right = Math.max(right, xyz[i]);
    top = Math.min(top, xyz[i + 1]);
    bottom = Math.max(bottom, xyz[i + 1]);
  }

  const x = (left + right) / 2,
    z = (top + bottom) / 2;
  const slope = Math.tan((fov * Math.PI) / 360);
  let zoom = 1;
  // Account for perspective on the near edge and reserve space for the HUD.
  for (let i = 0; i < floorCount; i += 3) {
    const dz = z - xyz[i + 1],
      dy = xyz[i + 2] - 0.7;
    const depth = dz * Math.cos(pitch) + dy * Math.sin(pitch);
    const height = dy * Math.cos(pitch) - dz * Math.sin(pitch);
    zoom = Math.max(
      zoom,
      Math.max(Math.abs(xyz[i] - x) / (aspect * 0.91), Math.abs(height) / 0.79) / slope - depth,
    );
  }

  return { foot: [x, 0, z], pitch, zoom };
}

// Assemble collision-derived proxies in spatial batches for frustum culling.
export function furnitureBatches({ shapes, instances }) {
  const batches = new Map();
  for (const [id, ...m] of instances) {
    const [kind, parts] = shapes[id];
    const cell = [Math.floor(m[3] / 16000), Math.floor(m[11] / 16000)];

    function solid(box, material, round = false) {
      const key = [...cell, material].join();
      if (!batches.has(key)) batches.set(key, { xyz: [], indices: [], material });
      const { xyz, indices } = batches.get(key);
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

export function miniTarget([x, y, z], u, v) {
  if (Math.hypot(u - 0.5, v - 0.5) > 0.5) return null;

  return { x: x + (u - 0.5) * miniSpan, y, z: z + (v - 0.5) * miniSpan };
}
