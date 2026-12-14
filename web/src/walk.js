// The same clipped navigation triangles as the relief, indexed by 2 m cells.
// Stacked passages must be queried at the current elevation, never max(Y).
/**
 * @typedef {{ xyz: ArrayLike<number>, faces: ArrayLike<number>, floorCount: number }} Mesh
 * @typedef {[x: number, y: number, z: number]} Position
 * @typedef {{
 *   a: Position, b: Position, c: Position,
 *   dx: number, dz: number, ux: number, uz: number, det: number
 * }} Triangle
 */
/** @param {Mesh} mesh */
export function navigation({ xyz, faces, floorCount }) {
  /** @type {Map<number, Triangle[]>} */
  const grid = new Map(),
    /** @type {Triangle[]} */
    tris = [],
    /** @type {(x: number, z: number) => number} */
    cell = (x, z) => Math.floor(x / 2) * 4096 + Math.floor(z / 2);
  /** @param {number} i @returns {Position} */
  const point = (i) => [xyz[i * 3], xyz[i * 3 + 2], xyz[i * 3 + 1]];
  for (let j = 0; j < faces.length && faces[j] * 3 < floorCount; j += 4) {
    const [a, b, c] = [faces[j], faces[j + 1], faces[j + 2]].map(point);
    const [x, , z] = a,
      dx = b[0] - x,
      dz = b[2] - z,
      ux = c[0] - x,
      uz = c[2] - z;
    const det = dx * uz - ux * dz;
    if (Math.abs(det) < 1e-7) continue;
    const t = { a, b, c, dx, dz, ux, uz, det };
    tris.push(t);
    for (
      let i = Math.floor(Math.min(x, b[0], c[0]) / 2);
      i <= Math.floor(Math.max(x, b[0], c[0]) / 2);
      i++
    )
      for (
        let k = Math.floor(Math.min(z, b[2], c[2]) / 2);
        k <= Math.floor(Math.max(z, b[2], c[2]) / 2);
        k++
      ) {
        const key = i * 4096 + k;
        const bucket = grid.get(key);
        if (bucket) bucket.push(t);
        else grid.set(key, [t]);
      }
  }

  /**
   * @param {number} x
   * @param {number} z
   * @param {number} y
   * @returns {number | null}
   */
  function ground(x, z, y, step = Infinity) {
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

  /**
   * @param {number} x
   * @param {number} z
   * @returns {Position | null}
   */
  function snap(x, z, y = 0) {
    const hit = ground(x, z, y);
    let best = hit === null ? Infinity : (hit - y) ** 2;
    /** @type {Position | null} */
    let result = hit === null ? null : [x, hit, z];
    if (best < 0.02) return result;
    for (const { a, b, c } of tris) {
      for (const [p, q] of [
        [a, b],
        [b, c],
        [c, a],
      ]) {
        const dx = q[0] - p[0],
          dz = q[2] - p[2],
          dy = q[1] - p[1];
        const k = Math.min(
          1,
          Math.max(
            0,
            ((x - p[0]) * dx + (z - p[2]) * dz + (y - p[1]) * dy) / (dx * dx + dz * dz + dy * dy),
          ),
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

  /**
   * @param {number[]} p
   * @param {number} dx
   * @param {number} dz
   */
  function advance(p, dx, dz) {
    const count = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.07));
    dx /= count;
    dz /= count;
    for (let i = 0; i < count; i++) {
      const [x, y, z] = p;
      for (const [X, Z] of [
        [x + dx, z + dz],
        [x + dx, z],
        [x, z + dz],
      ]) {
        if (X === x && Z === z) continue;
        const h = ground(X, Z, y, 0.34);
        if (h === null) continue;
        p = [X, h, Z];
        break;
      }
    }

    return p;
  }

  /** @param {number[]} point */
  function heading([x, y, z]) {
    let best = 0,
      yaw = 0;
    for (let i = 0; i < 32; i++) {
      const a = (i * Math.PI) / 16;
      let space = 0;
      for (const offset of [0, -0.36, 0.36]) {
        /** @type {number | null} */
        let h = y;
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
/**
 * @param {number} x
 * @param {number} z
 */
export const beyondRooms = (x, z) => Math.abs(x - 140) >= 183 || Math.abs(z - 140) >= 183;

// Use only the existing relief where a room pack is absent. The navigation
// floor is already drawn. Extrude the 1.1 m wall section to an illustrative
// height, retaining the original Y of platforms, stairs and furniture.
/**
 * @param {Mesh} mesh
 * @param {number} x
 * @param {number} z
 */
export function reliefTile({ xyz, faces, floorCount }, x, z, edgeOnly = false) {
  /** @type {Map<number, number[]>} */
  const batches = new Map();
  for (let j = 0; j < faces.length; j += 4) {
    const a = faces[j] * 3,
      b = faces[j + 1] * 3,
      c = faces[j + 2] * 3;
    if (a < floorCount) continue;
    const u = (xyz[a] + xyz[b] + xyz[c]) / 3,
      v = (xyz[a + 1] + xyz[b + 1] + xyz[c + 1]) / 3;
    if (u < x || u >= x + 64 || v < z || v >= z + 64) continue;
    if (edgeOnly && !beyondRooms(u, v)) continue;
    const k = faces[j + 3],
      wall = k === 2 || k === 3;
    const kind = wall ? 0 : k === 4 || k === 1 ? 2 : k === 15 ? 6 : k === 13 ? 5 : 4;
    let verts = batches.get(kind);
    if (!verts) {
      verts = [];
      batches.set(kind, verts);
    }

    for (const i of [a, b, c]) {
      const h = xyz[i + 2];
      verts.push(xyz[i], wall ? (h > 0 ? 3.85 : -0.14) : h, xyz[i + 1]);
    }
  }

  return batches;
}
