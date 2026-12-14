// Intersect wall faces with the horizontal clipping plane. ATX triangles
// have no winding and adjacent rooms need not share vertex indices.
/**
 * @param {{ xyz: ArrayLike<number>, faces: ArrayLike<number>, kind: number }[]} parts
 * @param {number} height
 */
export function sectionCaps(parts, height) {
  /** @type {number[]} */
  const vertices = [],
    /** @type {number[]} */
    indices = [];

  /**
   * @param {number} ax
   * @param {number} az
   * @param {number} bx
   * @param {number} bz
   * @param {number} cx
   * @param {number} cz
   * @param {number} dx
   * @param {number} dz
   */
  function quad(ax, az, bx, bz, cx, cz, dx, dz) {
    const i = vertices.length / 3;
    vertices.push(ax, height, az, bx, height, bz, cx, height, cz, dx, height, dz);
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }

  const bins = new Map();

  /**
   * @param {number} x
   * @param {number} z
   * @param {number} X
   * @param {number} Z
   * @param {number} kind
   */
  function edge(x, z, X, Z, kind) {
    const len = Math.hypot(X - x, Z - z);
    if (len < 0.004) return;
    const u = (X - x) / len,
      v = (Z - z) / len;
    // Thin lip on the exposed edge, including single-sided trim.
    const w = 0.035;
    quad(x - v * w, z + u * w, X - v * w, Z + u * w, X + v * w, Z - u * w, x + v * w, z - u * w);
    const reach = kind === 3 ? 1.13 : kind === 4 ? 0.52 : 0.69;
    const segment = { x, z, X, Z, u, v, len, kind };
    // Query neighbours in world space. Sorting by dominant axis would
    // separate two faces of the same wall near a 45-degree turn.
    const left = Math.floor(Math.min(x, X) / 2),
      right = Math.floor(Math.max(x, X) / 2);
    const low = Math.floor(Math.min(z, Z) / 2),
      high = Math.floor(Math.max(z, Z) / 2);
    for (let i = left - 1; i <= right + 1; i++)
      for (let j = low - 1; j <= high + 1; j++) {
        const key = i * 4096 + j;
        const rows = bins.get(key);
        if (!rows) continue;
        for (const q of rows) {
          if (q.seen === segment || q.kind !== kind) continue;
          q.seen = segment;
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

    for (let i = left; i <= right; i++)
      for (let j = low; j <= high; j++) {
        const key = i * 4096 + j;
        if (!bins.has(key)) bins.set(key, []);
        bins.get(key).push(segment);
      }
  }

  for (const { xyz, faces, kind } of parts) {
    if (kind !== 0 && kind !== 3 && kind !== 4) continue;
    for (let i = 0; i < faces.length; i += 3) {
      let a = faces[i] * 3,
        b = faces[i + 1] * 3,
        c = faces[i + 2] * 3;
      const x = xyz[a + 1] < height,
        y = xyz[b + 1] < height,
        z = xyz[c + 1] < height;
      if (x === y && y === z) continue;
      if (x === y) {
        const t = a;
        a = c;
        c = t;
      } else if (x === z) {
        const t = a;
        a = b;
        b = t;
      }

      const h = height - xyz[a + 1],
        s = h / (xyz[b + 1] - xyz[a + 1]),
        t = h / (xyz[c + 1] - xyz[a + 1]);
      edge(
        xyz[a] + s * (xyz[b] - xyz[a]),
        xyz[a + 2] + s * (xyz[b + 2] - xyz[a + 2]),
        xyz[a] + t * (xyz[c] - xyz[a]),
        xyz[a + 2] + t * (xyz[c + 2] - xyz[a + 2]),
        kind,
      );
    }
  }

  return { xyz: new Float32Array(vertices), indices: new Uint32Array(indices) };
}
