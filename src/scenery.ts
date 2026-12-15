import { entry } from './entry.js';
import type { Batch } from './room-worker.js';
import { buildIndex, meshSphere } from './scene-index.js';

// Game 0.4.0.2, TransitionWay transforms 233304, 307140, 310305, 340884.
// These six-section scenes load between tiers. Each occupies a separate
// 24 m strip at least 40 m from the nearest in-tier navigation vertex.
const passages = [
  [261.5, 100.5],
  [61.2333, 3.8],
  [250.2333, 18.9333],
  [290.6333, 79.1833],
] as const;

export function isBackdrop(tier: number, x: number, z: number) {
  // Room_StartMenu #219839 has its own isolated navigation at Z 2–46.8.
  if (tier === 1 && x >= 0 && x < 80 && z >= 0 && z < 55) return true;
  const origin = passages[tier - 1];
  return !!origin && Math.abs(x - origin[0]) < 13 && Math.abs(z - origin[1]) < 7;
}

// ATX batches can combine distant sets of scenery under the same material.
// Remove only complete triangles. Both the camera fit and the worker's
// picking index must refer to the remaining vertices.
export function playableScenery(
  tier: number,
  xyz: Batch['xyz'],
  indices: Batch['indices'],
  kind: number,
): Batch | null {
  let hidden: Uint8Array | undefined;
  for (let i = 0; i < xyz.length; i += 3) {
    if (!isBackdrop(tier, entry(xyz, i), entry(xyz, i + 2))) continue;
    hidden ??= new Uint8Array(xyz.length / 3);
    hidden[i / 3] = 1;
  }
  if (!hidden) return { xyz, indices, kind, spatial: buildIndex(xyz, indices), sphere: meshSphere(xyz) };
  const remap = new Int32Array(xyz.length / 3).fill(-1);
  const vertices = new Float32Array(xyz.length);
  const faces = indices.slice();
  let n = 0,
    count = 0;
  for (let i = 0; i < indices.length; i += 3) {
    if (hidden[entry(indices, i)] && hidden[entry(indices, i + 1)] && hidden[entry(indices, i + 2)]) continue;
    for (let j = i; j < i + 3; j++) {
      const id = entry(indices, j);
      if (remap[id] === -1) {
        remap[id] = n / 3;
        vertices[n++] = entry(xyz, id * 3);
        vertices[n++] = entry(xyz, id * 3 + 1);
        vertices[n++] = entry(xyz, id * 3 + 2);
      }
      faces[count++] = entry(remap, id);
    }
  }
  if (!count) return null;
  const positions = vertices.subarray(0, n);
  const kept = faces.subarray(0, count);
  return {
    xyz: positions,
    indices: kept,
    kind,
    spatial: buildIndex(positions, kept),
    sphere: meshSphere(positions),
  };
}
