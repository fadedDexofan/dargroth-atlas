import { required } from './entry.js';

function compareBuffer(a: ArrayLike<number>, b: ArrayLike<number>) {
  if (a === b) return 0;
  if (a.length !== b.length) return a.length - b.length;
  for (let i = 0; i < a.length; i++) {
    const delta = required(a[i]) - required(b[i]);
    if (delta) return delta;
  }
  return 0;
}

// Intersect wall faces with the horizontal clipping plane. ATX triangles
// have no winding and adjacent rooms need not share vertex indices.
export function sectionCaps(
  parts: { xyz: ArrayLike<number>; faces: ArrayLike<number>; kind: number }[],
  height: number,
) {
  const vertices: number[] = [],
    indices: number[] = [];

  function quad(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number) {
    const i = vertices.length / 3;
    vertices.push(ax, height, az, bx, height, bz, cx, height, cz, dx, height, dz);
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }

  type Segment = { x: number; z: number; u: number; v: number; len: number; kind: number; seen: number };
  const bins = new Map<number, Segment[]>();
  let visit = 0;

  function edge(x: number, z: number, X: number, Z: number, kind: number) {
    const len = Math.hypot(X - x, Z - z);
    if (len < 0.004) return;
    const u = (X - x) / len,
      v = (Z - z) / len;
    // Thin lip on the exposed edge, including single-sided trim.
    const w = 0.035;
    quad(x - v * w, z + u * w, X - v * w, Z + u * w, X + v * w, Z - u * w, x + v * w, z - u * w);
    const reach = kind === 3 ? 1.13 : kind === 4 ? 0.52 : 0.69;
    const segment = { x, z, u, v, len, kind, seen: 0 };
    // A face may span several cells. Pair it only once with each new edge.
    visit++;
    // Query neighbours in world space. Sorting by dominant axis would
    // separate two faces of the same wall near a 45-degree turn.
    // A bridge cannot extend more than reach along the normal. Only
    // inspect cells intersecting that expanded segment.
    const minX = Math.min(x, X),
      maxX = Math.max(x, X),
      minZ = Math.min(z, Z),
      maxZ = Math.max(z, Z);
    const endX = Math.floor((maxX + reach) / 2),
      endZ = Math.floor((maxZ + reach) / 2);
    for (let i = Math.floor((minX - reach) / 2); i <= endX; i++)
      for (let j = Math.floor((minZ - reach) / 2); j <= endZ; j++) {
        const key = i * 4096 + j;
        const rows = bins.get(key);
        if (!rows) continue;
        for (const q of rows) {
          if (q.seen === visit || q.kind !== kind) continue;
          q.seen = visit;
          const dot = u * q.u + v * q.v;
          if (Math.abs(dot) < 0.965) continue;
          const t = (q.x - x) * u + (q.z - z) * v;
          const end = t + q.len * dot;
          const from = Math.max(0, Math.min(t, end)),
            to = Math.min(len, Math.max(t, end));
          if (to - from < 0.002) continue;
          const distance = (q.z - z) * u - (q.x - x) * v;
          const slope = (u * q.v - v * q.u) / dot;
          const first = distance + (from - t) * slope,
            last = distance + (to - t) * slope;
          if (Math.max(Math.abs(first), Math.abs(last)) > reach || first * last <= 0) continue;
          const ax = x + u * from,
            az = z + v * from,
            bx = x + u * to,
            bz = z + v * to;
          quad(ax, az, bx, bz, bx - v * last, bz + u * last, ax - v * first, az + u * first);
        }
      }

    const left = Math.floor(minX / 2),
      right = Math.floor(maxX / 2),
      low = Math.floor(minZ / 2),
      high = Math.floor(maxZ / 2);
    for (let i = left; i <= right; i++)
      for (let j = low; j <= high; j++) {
        const key = i * 4096 + j;
        const rows = bins.get(key);
        if (rows) rows.push(segment);
        else bins.set(key, [segment]);
      }
  }

  // The second edge sets the projection axis when two wall faces meet.
  // Room downloads finish in arbitrary order. Order the batches once per
  // cut, without moving vertices or changing the caller's upload order.
  const ordered = parts
    .slice()
    .sort((a, b) => a.kind - b.kind || compareBuffer(a.xyz, b.xyz) || compareBuffer(a.faces, b.faces));
  for (const { xyz, faces, kind } of ordered) {
    if (kind !== 0 && kind !== 3 && kind !== 4) continue;
    for (let i = 0; i < faces.length; i += 3) {
      let a = required(faces[i]) * 3,
        b = required(faces[i + 1]) * 3,
        c = required(faces[i + 2]) * 3;
      let ay = required(xyz[a + 1]),
        by = required(xyz[b + 1]),
        cy = required(xyz[c + 1]);
      const x = ay < height,
        y = by < height,
        z = cy < height;
      if (x === y && y === z) continue;
      if (x === y) {
        const t = a;
        a = c;
        c = t;
        const ty = ay;
        ay = cy;
        cy = ty;
      } else if (x === z) {
        const t = a;
        a = b;
        b = t;
        const ty = ay;
        ay = by;
        by = ty;
      }

      const ax = required(xyz[a]),
        az = required(xyz[a + 2]);
      const h = height - ay,
        s = h / (by - ay),
        t = h / (cy - ay);
      edge(
        ax + s * (required(xyz[b]) - ax),
        az + s * (required(xyz[b + 2]) - az),
        ax + t * (required(xyz[c]) - ax),
        az + t * (required(xyz[c + 2]) - az),
        kind,
      );
    }
  }

  return { xyz: new Float32Array(vertices), indices: new Uint32Array(indices) };
}
