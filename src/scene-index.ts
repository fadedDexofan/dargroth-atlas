import type { Material } from './rooms.js';
import type { Matrix4 as Matrix, Mesh, ShaderMaterial } from './three.js';
// Scene positions are baked world coordinates. Keep face order in the draw
// buffer: container picking and the wall slicer use its triangle numbers.
import { Vector3, BufferAttribute, BufferGeometry } from './three.js';
import { createCore } from './core.js';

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
    for (let j = 0; j < 4; j++) out[plane * 4 + j] = e[4 * j + 3] + sign * e[4 * j + i];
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
    for (let i = 0; i < meshes.length; i++) {
      const m = meshes[i],
        offset = i * stride;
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
        eye[0],
        eye[1],
        eye[2],
        cut,
        reach,
        aerial,
        original,
        lid ? meshes.indexOf(lid) : -1,
      );
      if (selected === 0) throw RangeError('Invalid visibility flags');
      near.length = rowIds.length = 0;
      for (let i = 0; i < meshes.length; i++) {
        const m = meshes[i],
          offset = i * stride;
        const detail = rows[offset + 12];
        m.visible = detail !== 0;
        if (!detail) continue;
        if (m.scenery) {
          const { count, lod } = m.scenery;
          m.range = rows[offset + 11];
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
      for (let i = 0; i < near.length; i++) near[i].visible = !!rows[rowIds[i] + 13];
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
function parallelHit(bounds: Float32Array, j: number, origin: number[], inv: number[], limit: number, cut: number) {
  let near = 0;
  for (let k = 0; k < 3; k++) {
    const a = bounds[j + k],
      b = k === 1 ? Math.min(cut, bounds[j + k + 3]) : bounds[j + k + 3];
    if (b < a) return false;
    if (!Number.isFinite(inv[k])) {
      if (origin[k] < a || origin[k] > b) return false;
      continue;
    }

    const s = (a - origin[k]) * inv[k],
      t = (b - origin[k]) * inv[k];
    near = Math.max(near, Math.min(s, t));
    limit = Math.min(limit, Math.max(s, t));
    if (near > limit + 1e-8) return false;
  }

  return true;
}

export function createTracer(scene = createScene()) {
  const origin: number[] = [],
    inv: number[] = [];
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
    ray.origin.toArray(origin);
    ray.direction.toArray(inv);
    for (let i = 0; i < 3; i++) inv[i] = 1 / inv[i];
    const dx = inv[0],
      dy = inv[1],
      dz = inv[2];
    const finite = Number.isFinite(dx) && Number.isFinite(dy) && Number.isFinite(dz);
    const x = dx < 0 ? 3 : 0,
      z = dz < 0 ? 5 : 2;
    const ox = origin[0],
      oy = origin[1],
      oz = origin[2];

    let best: Hit | undefined,
      bestId = Infinity,
      limit = caster.far;

    function intersects(bounds: Float32Array, j: number) {
      if (!finite) return parallelHit(bounds, j, origin, inv, limit, cut);
      const low = bounds[j + 1];
      if (low > cut) return false;
      let near = Math.max(0, (bounds[j + x] - ox) * dx, (bounds[j + z] - oz) * dz);
      let far = Math.min(limit, (bounds[j + (3 - x)] - ox) * dx, (bounds[j + (7 - z)] - oz) * dz);
      if (near > far + 1e-8) return false;
      const a = (low - oy) * dy;
      const b = (Math.min(cut, bounds[j + 4]) - oy) * dy;
      near = Math.max(near, dy < 0 ? b : a);
      far = Math.min(far, dy < 0 ? a : b);

      return near <= far + 1e-8;
    }

    for (const id of scene.candidates(meshes, ray, limit, cut)) {
      const mesh = meshes[id];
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
      const xyz = mesh.geometry.attributes.position.array;
      const indices = mesh.geometry.index.array;
      if (!nodes.length) continue;
      let count = 0;
      const flush = () => {
        const { origin: o, direction: d } = ray;
        const faceIndex = core.ray_cast(count, o.x, o.y, o.z, d.x, d.y, d.z, caster.near, limit, cut, blockedBelow);
        count = 0;
        if (faceIndex === -1) return;
        if (faceIndex < 0) throw RangeError('Invalid ray batch');
        if (best && hit[3] === limit && (id > bestId || (id === bestId && faceIndex >= best.faceIndex))) return;
        bestId = id;
        limit = hit[3];
        best = { object: mesh, faceIndex, distance: limit, point: new Vector3(hit[0], hit[1], hit[2]) };
      };

      // The scene pass already tested the root at the original far limit.
      for (let n = 0; n < nodes.length;) {
        if ((n || best) && !intersects(bounds, n * 2)) {
          n = nodes[n + 2] * 3;
          continue;
        }

        for (let i = nodes[n]; i < nodes[n + 1]; i++) {
          const face = faces[i],
            start = face * 3;
          let off = count * 10;
          for (let j = start; j < start + 3; j++) {
            const k = indices[j] * 3;
            input[off++] = xyz[k];
            input[off++] = xyz[k + 1];
            input[off++] = xyz[k + 2];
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
