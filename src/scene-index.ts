import type { Material } from './rooms.js';
import type { Matrix4 as Matrix, Mesh, ShaderMaterial } from './three.js';
// Scene positions are baked world coordinates. Keep face order in the draw
// buffer: container picking and the wall slicer use its triangle numbers.
import { Vector3, BufferAttribute, BufferGeometry } from './three.js';
import { createCore } from './core.js';
import { entry, required } from './entry.js';

// One scratch instance per worker. Copy the finished arrays before transferring
// them to the renderer, since the next batch can grow or reuse WASM memory.
const builder = createCore();

export function buildIndex(xyz: ArrayLike<number>, indices: ArrayLike<number>) {
  const base = builder.tree_input(xyz.length + indices.length);
  if (!base) throw RangeError('Scene mesh exceeds available memory');
  new Float32Array(builder.memory.buffer, base, xyz.length).set(xyz);
  new Uint32Array(builder.memory.buffer, base + xyz.length * 4, indices.length).set(indices);
  const n = builder.tree_build(xyz.length);
  if (!n) throw Error('Invalid scene triangle');
  const { buffer } = builder.memory;

  return {
    bounds: new Float32Array(buffer, builder.tree_bounds(), n * 6).slice(),
    nodes: new Uint32Array(buffer, builder.tree_nodes(), n * 3).slice(),
    faces: new Uint32Array(buffer, builder.tree_faces(), indices.length / 3).slice(),
  };
}

// The sphere used for LOD, clipping and cuts includes every vertex, even
// unused ones. The picking tree only covers full-detail indexed triangles.
// Send plain numbers because structured cloning drops Three.js prototypes.
export function meshSphere(xyz: Float32Array | Int16Array): [number, number, number, number] {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(xyz, 3));
  geometry.computeBoundingSphere();
  const sphere = geometry.boundingSphere;
  if (!sphere) throw Error('Missing mesh bounds');
  const { x, y, z } = sphere.center;
  return [x, y, z, sphere.radius];
}

type Ray = { origin: Vector3; direction: Vector3 };
export type RoomMesh = Mesh & {
  geometry: {
    index: { array: Uint16Array | Uint32Array };
    boundingSphere: NonNullable<BufferGeometry['boundingSphere']>;
  };
  sectionKind?: number;
  localSurface?: ShaderMaterial;
  containerIds?: Uint32Array;
  spatial?: ReturnType<typeof buildIndex> | null;
  scenery?: Material | { surface: number; small?: never; count?: never; lod?: never };
  derived?: boolean;
  infill?: boolean;
  range?: number;
};
type Hit = { object: RoomMesh; faceIndex: number; distance: number; point: Vector3 };
export type Caster = {
  ray: Ray;
  near: number;
  far: number;
  intersectObject(mesh: RoomMesh, recursive: false): Hit[];
};

// The mesh may intersect the frustum even if none of its vertices lie inside.
// Only reject a batch when one homogeneous clip plane separates it completely.
export function clipPlanes(out: Float64Array, matrix: Matrix) {
  const e = matrix.elements;
  for (let plane = 0; plane < 6; plane++) {
    const i = plane >> 1;
    const sign = plane % 2 ? -1 : 1;
    for (let j = 0; j < 4; j++) out[plane * 4 + j] = required(e[4 * j + 3]) + sign * required(e[4 * j + i]);
  }
}

// Keep the scene table separate from the worker scratch buffers. Positions
// are baked in world space. Adding or removing a mesh invalidates row IDs.
export function createScene() {
  const core = createCore(),
    near: RoomMesh[] = [],
    rowIds: number[] = [];
  const stride = 14;

  let source: RoomMesh[] | null, rows: Float64Array, planes: Float64Array, ids: Uint32Array;

  function prepare(meshes: RoomMesh[]) {
    if (source === meshes && rows.length === meshes.length * stride) return;
    // [min xyz, max xyz, sphere xyz/radius, flags, range, detail, visible].
    // scene_input may grow memory. Bind every view after it returns.
    const ptr = core.scene_input(meshes.length);
    if (!ptr) throw RangeError('Scene table exceeds available memory');
    const { buffer } = core.memory;
    rows = new Float64Array(buffer, ptr, meshes.length * stride);
    planes = new Float64Array(buffer, core.scene_planes(), 24);
    ids = new Uint32Array(buffer, core.scene_candidates(), meshes.length);
    for (const [i, m] of meshes.entries()) {
      const offset = i * stride;
      if (m.spatial) rows.set(m.spatial.bounds.subarray(0, 6), offset);
      const sphere = m.geometry.boundingSphere;
      if (sphere) {
        sphere.center.toArray(rows, offset + 6);
        rows[offset + 9] = sphere.radius;
      }

      rows[offset + 10] = (m.spatial ? 1 : 0) | (m.scenery ? 2 : 0) | (m.scenery?.small ? 4 : 0) | (m.derived ? 8 : 0);
    }

    source = meshes;
  }

  return {
    invalidate() {
      source = null;
    },

    select(
      meshes: RoomMesh[],
      eye: number[],
      cut: number,
      reach: number,
      aerial: boolean,
      original: boolean,
      lid: RoomMesh | null | undefined,
    ) {
      prepare(meshes);
      const selected = core.scene_select(
        entry(eye, 0),
        entry(eye, 1),
        entry(eye, 2),
        cut,
        reach,
        aerial,
        original,
        lid ? meshes.indexOf(lid) : -1,
      );
      if (selected === 0) throw RangeError('Invalid visibility flags');
      near.length = rowIds.length = 0;
      for (let i = 0; i < meshes.length; i++) {
        const m = required(meshes[i]),
          offset = i * stride;
        const detail = required(rows[offset + 12]);
        m.visible = detail !== 0;
        if (!detail) continue;
        if (m.scenery) {
          const { count, lod } = m.scenery;
          m.range = required(rows[offset + 11]);
          if (lod) {
            if (detail === 2) m.geometry.setDrawRange(count, lod);
            else m.geometry.setDrawRange(0, count);
          }
        }

        near.push(m);
        rowIds.push(offset);
      }

      return near;
    },

    clip(matrix: Matrix, cut: number) {
      clipPlanes(planes, matrix);
      core.scene_clip(cut);
      for (let i = 0; i < near.length; i++) {
        const offset = required(rowIds[i]);
        required(near[i]).visible = !!required(rows[offset + 13]);
      }
    },

    candidates(meshes: RoomMesh[], ray: Ray, limit: number, cut: number) {
      prepare(meshes);
      const { origin: o, direction: d } = ray;

      const count = core.scene_ray(o.x, o.y, o.z, d.x, d.y, d.z, limit, cut);
      if (count < 0) throw RangeError('Invalid scene table');

      return ids.subarray(0, count);
    },
  };
}

// Parallel rays need a containment test. For the common oblique ray, reuse
// the sign of each reciprocal to pick the near and far planes at every node.
function parallelHit(bounds: Float32Array, j: number, origin: Vector3, inv: Vector3, limit: number, cut: number) {
  let near = 0;
  for (let k = 0; k < 3; k++) {
    const a = required(bounds[j + k]),
      high = required(bounds[j + k + 3]);
    const b = k === 1 ? Math.min(cut, high) : high;
    if (b < a) return false;
    const o = origin.getComponent(k),
      d = inv.getComponent(k);
    if (!Number.isFinite(d)) {
      if (o < a || o > b) return false;
      continue;
    }

    const s = (a - o) * d,
      t = (b - o) * d;
    near = Math.max(near, Math.min(s, t));
    limit = Math.min(limit, Math.max(s, t));
    if (near > limit + 1e-8) return false;
  }

  return true;
}

export function createTracer(scene = createScene()) {
  const inv = new Vector3();
  const core = createCore();
  const ptr = core.ray_input(),
    batch = core.ray_batch();
  const input = new Float32Array(core.memory.buffer, ptr, batch * 10);
  const words = new Uint32Array(core.memory.buffer, ptr, batch * 10);
  const hit = new Float64Array(core.memory.buffer, core.ray_hit(), 4);

  // Only boolean line-of-sight and movement checks can stop at the first
  // obstruction. Picking always resolves the nearest triangle, breaking
  // distance ties by original scene order and then by original face ID.

  return function trace(
    meshes: RoomMesh[],
    caster: Caster,
    cut: number,
    skipInfill = false,
    blockedBelow = 0,
  ): Hit | undefined {
    const { ray } = caster;
    const { origin, direction } = ray;
    const dx = 1 / direction.x,
      dy = 1 / direction.y,
      dz = 1 / direction.z;
    const finite = Number.isFinite(dx) && Number.isFinite(dy) && Number.isFinite(dz);
    if (!finite) inv.set(dx, dy, dz);
    const x = dx < 0 ? 3 : 0,
      z = dz < 0 ? 5 : 2;
    const { x: ox, y: oy, z: oz } = origin;

    let best: Hit | undefined,
      bestId = Infinity,
      limit = caster.far;

    function intersects(bounds: Float32Array, j: number) {
      if (!finite) return parallelHit(bounds, j, origin, inv, limit, cut);
      const low = required(bounds[j + 1]);
      if (low > cut) return false;
      let near = Math.max(0, (required(bounds[j + x]) - ox) * dx, (required(bounds[j + z]) - oz) * dz);
      let far = Math.min(limit, (required(bounds[j + (3 - x)]) - ox) * dx, (required(bounds[j + (7 - z)]) - oz) * dz);
      if (near > far + 1e-8) return false;
      const a = (low - oy) * dy;
      const b = (Math.min(cut, required(bounds[j + 4])) - oy) * dy;
      near = Math.max(near, dy < 0 ? b : a);
      far = Math.min(far, dy < 0 ? a : b);

      return near <= far + 1e-8;
    }

    for (const id of scene.candidates(meshes, ray, limit, cut)) {
      const mesh = entry(meshes, id);
      if (!mesh.visible || (skipInfill && mesh.infill)) continue;
      // Sliced caps and height-adjusted surfaces have mutable vertices.
      if (!mesh.spatial) {
        const hit = caster.intersectObject(mesh, false).find((h) => h.point.y <= cut);
        if (hit && (!best || hit.distance < limit || (hit.distance === limit && id < bestId))) {
          bestId = id;
          best = hit;
          limit = hit.distance;
          if (best && limit < blockedBelow) return best;
        }

        continue;
      }

      const { bounds, nodes, faces } = mesh.spatial;
      const position = mesh.geometry.attributes.position;
      if (!position) throw Error('Missing mesh positions');
      const xyz = position.array;
      const indices = mesh.geometry.index.array;
      if (!nodes.length) continue;
      let count = 0;
      const flush = () => {
        const { origin: o, direction: d } = ray;
        const faceIndex = core.ray_cast(count, o.x, o.y, o.z, d.x, d.y, d.z, caster.near, limit, cut, blockedBelow);
        count = 0;
        if (faceIndex === -1) return;
        if (faceIndex < 0) throw RangeError('Invalid ray batch');
        const distance = required(hit[3]);
        if (best && distance === limit && (id > bestId || (id === bestId && faceIndex >= best.faceIndex))) return;
        bestId = id;
        limit = distance;
        best = { object: mesh, faceIndex, distance, point: new Vector3().fromArray(hit) };
      };

      // The scene pass already tested the root at the original far limit.
      for (let n = 0; n < nodes.length;) {
        if ((n || best) && !intersects(bounds, n * 2)) {
          n = required(nodes[n + 2]) * 3;
          continue;
        }

        const end = required(nodes[n + 1]);
        for (let i = required(nodes[n]); i < end; i++) {
          const face = required(faces[i]),
            start = face * 3;
          let off = count * 10;
          for (let j = start; j < start + 3; j++) {
            const k = required(indices[j]) * 3;
            input[off++] = required(xyz[k]);
            input[off++] = required(xyz[k + 1]);
            input[off++] = required(xyz[k + 2]);
          }

          words[off] = face;
          if (++count === batch) {
            flush();
            if (best && limit < blockedBelow) return best;
          }
        }

        n += 3;
      }

      if (count) flush();
      if (best && limit < blockedBelow) return best;
    }

    return best;
  };
}
