import { entry, required } from './entry.js';

// Active pivot_Wall_Hole{1,2}_001ATL_SpiderEggs transforms in the 0.4 index.
// Local depth points from the opening back into the rubble. The baked Web
// navigation island over each nest is a collision proxy, not a tiled bridge.
export const nests = [
  [73.5, 208.5, 1, 0],
  [111.5, 258.5, 0, 1],
  [117.5, 244.5, 1, 0],
  [117.5, 216.5, 1, 0],
  [185.5, 208.5, -1, 0],
] as const;

type Vertex = [x: number, y: number, z: number];
export type Terrain = {
  xyz: ArrayLike<number>;
  faces: ArrayLike<number>;
  floorCount: number;
  wallStart: number;
  propStart: number;
};
export type Ground = (x: number, z: number, y: number, step: number) => number | null;

export function nestSurface(tier: number, x: number, y: number, z: number) {
  if (tier !== 1 || y < 0.9 || y > 3.15) return false;

  return nests.some(([a, b, u, v]) => {
    const d = (a - x) * u + (b - z) * v,
      side = (x - a) * v - (z - b) * u;

    return d > 0 && d < 6.4 && Math.abs(side) < 1.75;
  });
}

export function foundations(tier: number, terrain: Terrain, ground: Ground) {
  const { xyz, faces, wallStart, propStart } = terrain;

  const stone: number[] = [],
    mound: number[] = [],
    core: number[] = [];
  sealVoids(terrain, ground, stone);

  function quad(buf: number[], a: Vertex, b: Vertex, c: Vertex, d: Vertex) {
    buf.push(...a, ...b, ...c, ...a, ...c, ...d);
  }

  // Continue the floor underneath the wall plinths. The baked walkable
  // contour stops short of walls by the navigation agent's clearance.
  const foot = (i: number): Vertex => [required(xyz[3 * i]), -0.012, required(xyz[3 * i + 1])];
  for (let j = wallStart; j < propStart; j += 4) {
    if (required(faces[j + 3]) !== 2) continue;
    const a = foot(required(faces[j]));
    const c = foot(required(faces[j + 2]));
    if (a[0] !== c[0] || a[2] !== c[2]) continue;
    const b = foot(required(faces[j + 1]));
    const dx = b[0] - a[0],
      dz = b[2] - a[2],
      length = Math.hypot(dx, dz);
    if (length < 0.01) continue;

    const offset = (p: Vertex, s: number, t: number): Vertex => [
      p[0] + (dx * s - dz * t) / length,
      -0.012,
      p[2] + (dz * s + dx * t) / length,
    ];
    // Only extend towards a neighbouring, near-level walkable surface.
    // Split long sides so a floor at one end cannot cover a drop at the other.
    const count = Math.ceil(length / 1.1);
    for (let i = 0; i < count; i++) {
      const start = (i * length) / count,
        end = ((i + 1) * length) / count;
      for (const side of [-1, 1]) {
        const [x, , z] = offset(a, (start + end) / 2, side * 0.94);
        const y = ground(x, z, 0, 0.39);
        if (y === null || y < -0.12) continue;
        const width = side * 0.8;
        quad(
          stone,
          offset(a, start - 0.19, 0),
          offset(a, start - 0.19, width),
          offset(a, end + 0.19, width),
          offset(a, end + 0.19, 0),
        );
      }
    }
  }

  if (tier === 1)
    for (const [x, z, u, v] of nests) {
      const at = (depth: number, side: number, height: number): Vertex => [
        x - depth * u + side * v,
        height,
        z - depth * v - side * u,
      ];
      quad(stone, at(-0.1, -3.9, -0.016), at(8.15, -3.9, -0.016), at(8.15, 3.9, -0.016), at(-0.1, 3.9, -0.016));
      // Broken masonry at the two sides of the opening. The coarse, porous
      // rock shell has no inside faces when the height slider cuts through it.
      for (const sign of [-1, 1]) {
        for (let k = 0; k < 3; k++) {
          const depth = 0.85 + 1.37 * k;
          const centre = sign * (2.06 + 0.13 * Math.cos(2 * k + sign));
          const levels: [height: number, width: number][] = [
            [-0.2, 1],
            [1.25, 1.05],
            [2.8, 1],
            [3.85, 0.88],
            [4.25, 0.18],
          ];

          function corner(j: number, l: number) {
            const a = (j * 2 * Math.PI) / 9 + 0.14 * l;
            const [y, w] = entry(levels, l);
            const radius = w * (1 + 0.11 * Math.cos(a * 3 + depth));

            return at(depth + 1.09 * radius * Math.cos(a), centre + 0.91 * radius * Math.sin(a), y);
          }

          for (let j = 0; j < 9; j++) {
            for (let l = 0; l < 4; l++)
              quad(core, corner(j, l), corner(j + 1, l), corner(j + 1, l + 1), corner(j, l + 1));
            core.push(...corner(j, 4), ...corner(j + 1, 4), ...at(depth, centre, 4.32));
          }
        }
      }

      const rings = 14,
        steps = 48;

      function point(i: number, j: number) {
        const angle = ((j % steps) * 2 * Math.PI) / steps;
        const r = i / rings;
        const ripple = Math.sin(7 * angle + r * 5) * 0.055 + Math.cos(4 * angle - r * 8) * 0.035;
        const d = 3.8 + (3.4 + ripple * 3) * r * Math.cos(angle);
        const s = (2.25 + ripple * 3) * r * Math.sin(angle);
        const crest = 2.12 + 0.21 * Math.sin((d - 2) * 0.8) + 0.23 * Math.cos(s * 2.6 + d * 0.6);
        const folds = 0.14 * Math.sin(5 * d + 2 * s) * Math.cos(4 * s - d) + 0.07 * Math.cos(7 * s - 3 * d);
        const h = crest + folds - 2.9 * r ** 3.2 + ripple * 2.8 * r;

        return at(d, s, h);
      }

      for (let i = 0; i < rings; i++)
        for (let j = 0; j < steps; j++) {
          const a = point(i, j),
            b = point(i + 1, j),
            c = point(i + 1, j + 1),
            d = point(i, j + 1);
          if (i) quad(mound, a, b, c, d);
          else mound.push(...a, ...b, ...c);
        }
    }

  return { stone, mound, core };
}

// Some one-metre obstacles have no visible model. Reuse only small, closed
// ground contours with level neighbours on all sides. Leave shafts, stair
// openings, detached islands and contours with ambiguous junctions alone.
function sealVoids({ xyz, faces, floorCount }: Terrain, ground: Ground, stone: number[]) {
  const edges = new Map<string, [number, number]>(),
    coords = new Map<number, number>();

  const id = (i: number) =>
    Math.round(required(xyz[i * 3]) * 100) * 100000 + Math.round(required(xyz[i * 3 + 1]) * 100);
  const level = (i: number) => Math.abs(required(xyz[3 * i + 2]) - 0.11) <= 0.3;
  function edge(p: number, u: number, v: number) {
    const key = u < v ? u + ':' + v : v + ':' + u;
    if (edges.has(key)) edges.delete(key);
    else edges.set(key, [u, v]);
    coords.set(u, p);
  }
  for (let i = 0; i < faces.length; i += 4) {
    const a = required(faces[i]);
    if (a * 3 >= floorCount) break;
    const b = required(faces[i + 1]);
    const c = required(faces[i + 2]);
    if (!level(a) || !level(b) || !level(c)) continue;
    const u = id(a);
    const v = id(b);
    const w = id(c);
    edge(a, u, v);
    edge(b, v, w);
    edge(c, w, u);
  }

  const links = new Map<number, number[]>();
  function link(a: number, b: number) {
    const row = links.get(a);
    if (row) row.push(b);
    else links.set(a, [b]);
  }
  for (const [a, b] of edges.values()) {
    link(a, b);
    link(b, a);
  }

  const seen = new Set<number>();
  for (const start of links.keys()) {
    if (seen.has(start)) continue;

    let prev: number | undefined,
      at: number | undefined = start;
    const ring: Vertex[] = [];
    while (at !== undefined && !seen.has(at)) {
      seen.add(at);
      const neighbours = links.get(at);
      const index = coords.get(at);
      if (neighbours?.length !== 2 || index === undefined) break;
      const p = index * 3;
      ring.push([required(xyz[p]), -0.012, required(xyz[p + 1])]);
      [prev, at] = [at, neighbours.find((n) => n !== prev)];
    }

    if (at !== start || ring.length < 3 || ring.length > 18) continue;
    const x = ring.reduce((s, p) => s + p[0], 0) / ring.length,
      z = ring.reduce((s, p) => s + p[2], 0) / ring.length;
    if (ring.some((p) => Math.hypot(x - p[0], z - p[2]) > 0.81) || ground(x, z, 0, 0.6) !== null) continue;
    let valid = true;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      if (ground(x + Math.cos(a) * 0.87, z + Math.sin(a) * 0.87, 0, 0.31) === null) valid = false;
    }

    if (valid)
      for (const [i, point] of ring.entries())
        stone.push(x, -0.012, z, ...point, ...entry(ring, (i + 1) % ring.length));
  }
}
