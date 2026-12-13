// Scene positions are baked world coordinates. Keep face order in the draw
// buffer: container picking and the wall slicer use its triangle numbers.
import { Vector3 } from './three.js';

export function buildIndex(xyz, indices) {
  const count = indices.length / 3;
  const faces = new Uint32Array(count);
  for (let i = 0; i < count; i++) faces[i] = i;
  const boxes = [],
    nodes = [];

  function partition(lo, hi, depth) {
    const node = nodes.length / 3;
    let x0 = Infinity,
      y0 = Infinity,
      z0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity,
      z1 = -Infinity;
    for (let i = lo; i < hi; i++) {
      const start = faces[i] * 3;
      for (let k = start; k < start + 3; k++) {
        const j = indices[k] * 3;
        const x = xyz[j],
          y = xyz[j + 1],
          z = xyz[j + 2];
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
        z0 = Math.min(z0, z);
        z1 = Math.max(z1, z);
      }
    }

    boxes.push(x0, y0, z0, x1, y1, z1);
    nodes.push(lo, hi, node + 1);
    if (hi - lo <= 40 || depth >= 22) return;
    const dx = x1 - x0,
      dy = y1 - y0,
      dz = z1 - z0;
    const axis = dx >= dy && dx >= dz ? 0 : dy >= dz ? 1 : 2;
    const split = 1.5 * (boxes[node * 6 + axis] + boxes[node * 6 + axis + 3]);
    let mid = lo;
    for (let i = lo; i < hi; i++) {
      const k = faces[i] * 3;
      const center =
        xyz[indices[k] * 3 + axis] + xyz[indices[k + 1] * 3 + axis] + xyz[indices[k + 2] * 3 + axis];
      if (center < split) {
        const q = faces[mid];
        faces[mid++] = faces[i];
        faces[i] = q;
      }
    }

    if (mid === lo || mid === hi) return;
    partition(lo, mid, depth + 1);
    partition(mid, hi, depth + 1);
    // Preorder escape link lets the tracer skip the whole subtree on a miss.
    nodes[node * 3 + 1] = lo;
    nodes[node * 3 + 2] = nodes.length / 3;
  }

  partition(0, count, 0);

  return { bounds: new Float32Array(boxes), nodes: new Uint32Array(nodes), faces };
}

// The mesh may intersect the frustum even if none of its vertices lie inside.
// Only reject a batch when one homogeneous clip plane separates it completely.
export function clipPlanes(out, matrix) {
  const e = matrix.elements;
  for (let plane = 0; plane < 6; plane++) {
    const i = plane >> 1;
    const sign = plane % 2 ? -1 : 1;
    for (let j = 0; j < 4; j++) out[plane * 4 + j] = e[4 * j + 3] + sign * e[4 * j + i];
  }
}

export function inView(planes, bounds, cut) {
  if (bounds[1] > cut) return false;
  for (let i = 0; i < 24; i += 4) {
    const x = planes[i],
      y = planes[i + 1],
      z = planes[i + 2];
    const d =
      x * (x > 0 ? bounds[3] : bounds[0]) +
      y * (y > 0 ? Math.min(cut, bounds[4]) : bounds[1]) +
      z * (z > 0 ? bounds[5] : bounds[2]) +
      planes[i + 3];
    if (d < -0.001) return false;
  }

  return true;
}

function intersects(bounds, j, origin, inv, limit, cut) {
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

export function createTracer() {
  const origin = [],
    inv = [];
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    point = new Vector3();

  return function trace(meshes, caster, cut, skipInfill = false) {
    const { ray } = caster;
    ray.origin.toArray(origin);
    ray.direction.toArray(inv);
    for (let i = 0; i < 3; i++) inv[i] = 1 / inv[i];
    let best,
      limit = caster.far;
    for (const mesh of meshes) {
      if (!mesh.visible || (skipInfill && mesh.infill)) continue;
      // Sliced caps and height-adjusted surfaces have mutable vertices.
      if (!mesh.spatial) {
        const hit = caster.intersectObject(mesh, false).find((h) => h.point.y <= cut);
        if (hit && (!best || hit.distance < limit)) {
          best = hit;
          limit = hit.distance;
        }

        continue;
      }

      const { bounds, nodes, faces } = mesh.spatial;
      const xyz = mesh.geometry.attributes.position.array;
      const indices = mesh.geometry.index.array;
      for (let n = 0; n < nodes.length;) {
        if (!intersects(bounds, n * 2, origin, inv, limit, cut)) {
          n = nodes[n + 2] * 3;
          continue;
        }

        for (let i = nodes[n]; i < nodes[n + 1]; i++) {
          const faceIndex = faces[i],
            j = faceIndex * 3;
          a.fromArray(xyz, indices[j] * 3);
          b.fromArray(xyz, indices[j + 1] * 3);
          c.fromArray(xyz, indices[j + 2] * 3);
          if (!ray.intersectTriangle(a, b, c, false, point) || point.y > cut) continue;
          const distance = ray.origin.distanceTo(point);
          if (distance < caster.near || distance > limit) continue;
          if (best && distance === limit && (mesh !== best.object || faceIndex >= best.faceIndex))
            continue;
          limit = distance;
          best = { object: mesh, faceIndex, distance, point: point.clone() };
        }

        n += 3;
      }
    }

    return best;
  };
}
