// Frames are millimetres in the local Unity axes. The matrix includes the
// reflection into map space. Panel offsets belong to the section, not its parent.
const wood = 9,
  iron = 10,
  brass = 11,
  recess = 12;
const frontPanel = new Set(['cupboard', 'wall', 'shelf']);

type Box = [number, number, number, number, number, number];
export type Matrix = [number, number, number, number, number, number, number, number, number, number, number, number];
export function isMatrix(values: number[]): values is Matrix {
  return values.length === 12 && values.every(Number.isFinite);
}
export type Container = [id: number, style: string, matrix: Matrix, parts: Box[]];
export type Furniture = { shapes: [string, Box[]][]; instances: number[][] };

export function transform(m: Matrix, x: number, y: number, z: number): [number, number, number] {
  return [
    (m[0] * x + m[1] * y + m[2] * z + m[3]) / 1000,
    (m[4] * x + m[5] * y + m[6] * z + m[7]) / 1000,
    (m[8] * x + m[9] * y + m[10] * z + m[11]) / 1000,
  ];
}

export function chamber([id, style, m, parts]: Container) {
  if (!parts.length) return null;
  const panel = frontPanel.has(style);
  const mean = (axis: 0 | 1 | 2) => parts.reduce((sum, p) => sum + p[axis], 0) / parts.length / 1000;
  const [x, y, z] = transform(m, mean(0), mean(1), mean(2));
  // Doors face local +Z. Standard chest hinges sit on the +X edge.
  const yaw = panel ? Math.atan2(-m[2], m[10]) : Math.atan2(m[0], -m[8]);
  const top = Math.max(...parts.map(([a, b, c, , h]) => transform(m, a / 1000, (b + h / 2) / 1000, c / 1000)[1]));

  return {
    id,
    style,
    x,
    y,
    z,
    top,
    yaw,
    range: style === 'jewel' ? 1.55 : panel ? 3.15 : style === 'safe' ? 3.65 : 2.65,
  };
}

// A batch holds one material per 16 m cell. Triangle ownership keeps separate
// interactions even for adjacent drawers in the same cabinet.
type Batch = { xyz: number[]; indices: number[]; owners: number[]; material: number };

const corners = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
] as const;
const faces = [
  [0, 1, 2, 3],
  [7, 6, 5, 4],
  [0, 4, 5, 1],
  [1, 5, 6, 2],
  [2, 6, 7, 3],
  [3, 7, 4, 0],
] as const;

function metres([a, b, c, l, h, r]: Box): Box {
  return [a / 1000, b / 1000, c / 1000, l / 1000, h / 1000, r / 1000];
}

export function containerBatches(rows: Container[]): IterableIterator<Batch> {
  const cells = new Map<string, Batch>();
  for (const [id, style, m, parts] of rows) {
    const cell = [Math.floor(m[3] / 16000), Math.floor(m[11] / 16000)];
    const panel = frontPanel.has(style);

    // The two depths form a trapezoid in section. Adjacent lid segments
    // share their rims, while the straps follow a larger concentric arch.
    function solid(mat: number, x: number, y: number, z: number, w: number, h: number, d: number, upperDepth = d) {
      const key = [...cell, mat].join();
      let batch = cells.get(key);
      if (!batch) {
        batch = { xyz: [], indices: [], owners: [], material: mat };
        cells.set(key, batch);
      }
      const { xyz, indices, owners } = batch;
      const offset = xyz.length / 3;
      for (const sy of [-1, 1])
        for (const [sx, sz] of corners) {
          const u = x + (sx * w) / 2,
            v = z + (sz * (sy < 0 ? d : upperDepth)) / 2;
          xyz.push(...transform(m, panel ? u : -v, y + (sy * h) / 2, panel ? v : u));
        }

      for (const [a, b, c, d] of faces) {
        indices.push(offset + a, offset + b, offset + c, offset + a, offset + c, offset + d);
        owners.push(id, id);
      }
    }

    for (const box of parts) {
      const [a, b, c, l, h, r] = metres(box);
      if (panel) {
        const face = c + r / 2 + 0.013;
        const width = l * 0.97,
          height = h * 0.965;
        const metal = style === 'wall';
        solid(metal ? iron : wood, a, b, face - 0.026, width, height, 0.054);
        const trim = Math.min(0.047, height * 0.11);
        for (const sign of [-1, 1]) {
          solid(metal ? brass : wood, a, b + (sign * (height - trim)) / 2, face + 0.008, width, trim, 0.025);
          solid(metal ? brass : wood, a + (sign * (width - trim)) / 2, b, face + 0.008, trim, height - 2 * trim, 0.025);
        }

        const handle = h > 0.5 ? a - Math.sign(a) * width * 0.34 : a;
        solid(iron, handle, b, face + 0.02, 0.125, 0.086, 0.026);
        solid(brass, handle, b, face + 0.05, 0.078, 0.042, 0.048);
        continue;
      }

      const x = c,
        z = -a,
        w = r,
        d = l,
        base = b - h / 2;
      const valuable = style === 'treasure' || style === 'jewel';
      const trim = valuable ? brass : iron;
      if (style === 'safe') {
        solid(iron, x, b, z, w, h, d);
        for (const sign of [-1, 1]) {
          const y = b + sign * h * 0.22;
          solid(recess, x, y, z + d * 0.5, w * 0.89, h * 0.42, 0.025);
          solid(iron, x, y, z + d * 0.5 + 0.018, w * 0.84, h * 0.38, 0.026);
          solid(brass, x + w * 0.25, y, z + d * 0.5 + 0.049, 0.053, 0.17, 0.05);
        }

        continue;
      }

      const broken = style === 'broken';
      const body = broken ? h : h * 0.68;
      const t = Math.min(0.055, d * 0.105);
      solid(trim, x, base + t * 0.5, z, w + 0.008, t, d + 0.008);
      solid(recess, x, base + body * 0.13, z, w * 0.96, body * 0.22, d * 0.96);
      for (const sign of [-1, 1]) {
        solid(wood, x + (sign * (w - t)) / 2, base + body / 2, z, t, body, d);
        for (let i = 0; i < 3; i++) {
          if (broken && sign === 1 && i === 2) continue;
          solid(wood, x, base + (body * (i + 0.5)) / 3, z + (sign * (d - t)) / 2, w - 2 * t, body * 0.321, t);
        }

        solid(trim, x + sign * w * 0.344, base + body / 2, z, t, body, d + 0.016);
      }

      if (broken) continue;
      const lid = h - body;

      const arch = (material: number, center: number, width: number, rise: number, depth: number) => {
        const sections = 8;
        const angle = Math.PI / (2 * sections + 1);
        for (let i = 0; i < sections; i++) {
          const start = angle * i;
          const end = angle * (i + 1);
          const bottom = rise * Math.sin(start);
          const top = rise * Math.sin(end);
          solid(
            material,
            center,
            base + body + (bottom + top) / 2,
            z,
            width,
            top - bottom,
            depth * Math.cos(start),
            depth * Math.cos(end),
          );
        }
      };

      arch(wood, x, w, lid, d);
      const band = Math.min(0.008, t * 0.16);
      for (const sign of [-1, 1]) arch(trim, x + sign * w * 0.344, t, lid + band, d + 2 * band);

      solid(trim, x, base + body, z + d / 2, t * 2.9, t * 3.6, t * 0.72);
      solid(brass, x, base + body - t * 0.52, z + d / 2 + t * 0.55, t * 1.76, t * 1.84, t * 0.56);
      solid(recess, x, base + body - t * 0.52, z + d / 2 + t * 0.88, t * 0.42, t * 0.87, t * 0.16);
    }
  }

  return cells.values();
}

export function remainingFurniture(furniture: Furniture, rows: Container[]) {
  const replaced = new Set(
    rows.filter(([, kind]) => !frontPanel.has(kind) || kind === 'wall').map(([, , m]) => m.join()),
  );
  const instances = furniture.instances.filter(([id, ...m]) => {
    const shape = id === undefined ? undefined : furniture.shapes[id];
    if (!shape) throw RangeError('Missing furniture shape');
    return shape[0] !== 'chest' || !replaced.has(m.join());
  });

  return { shapes: furniture.shapes, instances };
}

// Match the main floor to the base of surveyed walls and platforms.
export function navigationHeight(height: number) {
  const y = height - 0.11;
  return Math.abs(y) < 0.18 ? -0.005 : y;
}

export function floorPositions(terrain: { floorCount: number; xyz: ArrayLike<number> }, rows: Container[]) {
  // The navigation bake can climb onto a chest. Restrict visual repairs to
  // upright boxes resting on the main floor, inside the actual oriented body.
  const columns = new Map<number, [Matrix, Box][]>();
  for (const [, style, m, parts] of rows) {
    if (style !== 'chest' || m[5] !== 1000 || m[4] || m[6] || parts.length !== 1) continue;
    const [part] = parts;
    if (!part) throw RangeError('Missing chest body');
    const [a, b, c, w, h, d] = part;
    if (Math.abs(m[7] + b - h / 2) >= 10) continue;
    const center = m[3] / 1000 + (a * m[0] + c * m[2]) / 1e6;
    const radius = (w * Math.abs(m[0]) + d * Math.abs(m[2])) / 2e6;
    for (let k = Math.floor(center - radius); k <= Math.floor(center + radius); k++) {
      const column = columns.get(k);
      if (column) column.push([m, part]);
      else columns.set(k, [[m, part]]);
    }
  }

  if (terrain.floorCount % 3 || terrain.floorCount > terrain.xyz.length) throw RangeError('Invalid floor vertex count');
  const floor = new Float32Array(terrain.floorCount);
  for (let i = 0; i < floor.length; i += 3) {
    const px = terrain.xyz[i];
    const pz = terrain.xyz[i + 1];
    const py = terrain.xyz[i + 2];
    if (px === undefined || py === undefined || pz === undefined) throw RangeError('Incomplete floor vertex');
    const fx = Math.fround(px);
    const fz = Math.fround(pz);
    floor[i] = fx;
    // Avoid a visible lip between the navigation clearance and the room tiles.
    const y = py - 0.11;
    floor[i + 1] = navigationHeight(py);
    floor[i + 2] = fz;
    if (y < 0.18 || y > 0.9) continue;
    const nearby = columns.get(Math.floor(fx));
    if (!nearby) continue;
    for (const [m, part] of nearby) {
      const dx = fx * 1000 - m[3],
        dz = fz * 1000 - m[11];
      const [a, b, c, w, h, d] = part;
      if (y * 1000 > m[7] + b + h / 2) continue;
      const det = m[0] * m[10] - m[2] * m[8];
      if (!det) continue;
      const x = (1000 * (m[10] * dx - m[2] * dz)) / det;
      const z = (1000 * (m[0] * dz - m[8] * dx)) / det;
      if (Math.abs(x - a) <= w / 2 && Math.abs(z - c) <= d / 2) {
        floor[i + 1] = -0.005;
        break;
      }
    }
  }

  return floor;
}
