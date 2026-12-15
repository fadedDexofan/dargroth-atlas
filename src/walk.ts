import { required } from './entry.js';
import type { Vec as Position } from './interactions.js';

// The same footprint as the relief, with optional deck-to-rock profiles for Walk.
export type WalkProfiles = Map<number, { end: number; profile: number[] }>;
// Stacked passages must be queried at the current elevation, never max(Y).
type Mesh = { xyz: ArrayLike<number>; faces: ArrayLike<number>; floorCount: number; walk?: WalkProfiles };
type Triangle = {
  a: Position;
  b: Position;
  c: Position;
  dx: number;
  dz: number;
  ux: number;
  uz: number;
  det: number;
};

export function navigation({ xyz, faces, floorCount, walk }: Mesh) {
  const grid: Map<number, Triangle[]> = new Map(),
    tris: Triangle[] = [],
    cell: (x: number, z: number) => number = (x, z) => Math.floor(x / 2) * 4096 + Math.floor(z / 2);

  function add(a: Position, b: Position, c: Position) {
    const [x, , z] = a,
      dx = b[0] - x,
      dz = b[2] - z,
      ux = c[0] - x,
      uz = c[2] - z;
    const det = dx * uz - ux * dz;
    if (Math.abs(det) < 1e-7) return;
    const t = { a, b, c, dx, dz, ux, uz, det };
    tris.push(t);
    for (let i = Math.floor(Math.min(x, b[0], c[0]) / 2); i <= Math.floor(Math.max(x, b[0], c[0]) / 2); i++)
      for (let k = Math.floor(Math.min(z, b[2], c[2]) / 2); k <= Math.floor(Math.max(z, b[2], c[2]) / 2); k++) {
        const key = i * 4096 + k;
        const bucket = grid.get(key);
        if (bucket) bucket.push(t);
        else grid.set(key, [t]);
      }
  }

  const point = (i: number): Position => [required(xyz[i * 3]), required(xyz[i * 3 + 2]), required(xyz[i * 3 + 1])];
  for (let j = 0; j < faces.length;) {
    const first = required(faces[j]);
    if (first * 3 >= floorCount) break;
    const patch = walk?.get(j);
    if (patch) {
      const v = patch.profile;
      const metres = (i: number) => Math.fround(required(v[i]) / 100);
      const knot = (i: number): Position => [metres(i), metres(i + 2), metres(i + 1)];
      for (let k = 0; k < v.length; k += 9) add(knot(k), knot(k + 3), knot(k + 6));
      j = patch.end;
    } else {
      add(point(first), point(required(faces[j + 1])), point(required(faces[j + 2])));
      j += 4;
    }
  }

  function ground(x: number, z: number, y: number, step = Infinity): number | null {
    let h = null,
      dist = step;
    for (const t of grid.get(cell(x, z)) || []) {
      const { a, b, c, dx, dz, ux, uz, det } = t,
        X = x - a[0],
        Z = z - a[2];
      const u = (X * uz - Z * ux) / det,
        v = (Z * dx - X * dz) / det;
      if (u < -0.00001 || v < -0.00001 || u + v > 1.00001) continue;
      const hit = a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1]);
      if (Math.abs(hit - y) <= dist) {
        h = hit;
        dist = Math.abs(hit - y);
      }
    }

    return h;
  }

  function snap(x: number, z: number, y = 0): Position | null {
    const hit = ground(x, z, y);
    let best = hit === null ? Infinity : (hit - y) ** 2;

    let result: Position | null = hit === null ? null : [x, hit, z];
    if (best < 0.02) return result;
    for (const { a, b, c } of tris) {
      for (const [p, q] of [
        [a, b],
        [b, c],
        [c, a],
      ] as const) {
        const dx = q[0] - p[0],
          dz = q[2] - p[2],
          dy = q[1] - p[1];
        const k = Math.min(
          1,
          Math.max(0, ((x - p[0]) * dx + (z - p[2]) * dz + (y - p[1]) * dy) / (dx * dx + dz * dz + dy * dy)),
        );
        const X = p[0] + dx * k,
          Y = p[1] + dy * k,
          Z = p[2] + dz * k,
          d = (X - x) ** 2 + (Y - y) ** 2 + (Z - z) ** 2;
        if (d < best) {
          best = d;
          result = [X, Y, Z];
        }
      }
    }

    return result;
  }

  function advance(p: Position, dx: number, dz: number) {
    const count = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.07));
    dx /= count;
    dz /= count;
    for (let i = 0; i < count; i++) {
      const [x, y, z] = p;
      for (const [X, Z] of [
        [x + dx, z + dz],
        [x + dx, z],
        [x, z + dz],
      ] as const) {
        if (X === x && Z === z) continue;
        const h = ground(X, Z, y, 0.34);
        if (h === null) continue;
        p = [X, h, Z];
        break;
      }
    }

    return p;
  }

  function heading([x, y, z]: Position) {
    let best = 0,
      yaw = 0;
    for (let i = 0; i < 32; i++) {
      const a = (i * Math.PI) / 16;
      let space = 0;
      for (const offset of [0, -0.36, 0.36]) {
        let h: number | null = y;
        for (let r = 0.22; r <= 10; r += 0.22) {
          h = ground(x + Math.sin(a + offset) * r, z - Math.cos(a + offset) * r, h, 0.44);
          if (h === null) break;
          space += offset ? 1 : 2;
        }
      }

      if (space > best) {
        best = space;
        yaw = a;
      }
    }

    return yaw;
  }

  return { ground, snap, advance, heading, walkable: tris.length > 0 };
}

// Public ATX1 streams keep triangle centres inside the exporter crop.
export const beyondRooms = (x: number, z: number) => Math.abs(x - 140) >= 183 || Math.abs(z - 140) >= 183;

// Use only the existing relief where a room pack is absent. The navigation
// floor is already drawn. Extrude the 1.1 m wall section to an illustrative
// height, retaining the original Y of platforms, stairs and furniture.
export function reliefTile({ xyz, faces, floorCount }: Mesh, x: number, z: number, edgeOnly = false) {
  const batches: Map<number, number[]> = new Map();
  for (let j = 0; j < faces.length; j += 4) {
    const a = required(faces[j]) * 3,
      b = required(faces[j + 1]) * 3,
      c = required(faces[j + 2]) * 3;
    if (a < floorCount) continue;
    const u = (required(xyz[a]) + required(xyz[b]) + required(xyz[c])) / 3,
      v = (required(xyz[a + 1]) + required(xyz[b + 1]) + required(xyz[c + 1])) / 3;
    if (u < x || u >= x + 64 || v < z || v >= z + 64) continue;
    if (edgeOnly && !beyondRooms(u, v)) continue;
    const k = required(faces[j + 3]),
      wall = k === 2 || k === 3;
    const kind = wall ? 0 : k === 4 || k === 1 ? 2 : k === 15 ? 6 : k === 13 ? 5 : 4;
    let verts = batches.get(kind);
    if (!verts) {
      verts = [];
      batches.set(kind, verts);
    }

    for (const i of [a, b, c]) {
      const h = required(xyz[i + 2]);
      verts.push(required(xyz[i]), wall ? (h > 0 ? 3.85 : -0.14) : h, required(xyz[i + 1]));
    }
  }

  return batches;
}
