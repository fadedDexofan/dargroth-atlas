import { navigationHeight } from './containers.js';
import { wallSupport, type Ground, type Terrain } from './foundations.js';
import { entry } from './entry.js';
import type { Batch } from './room-worker.js';
import { buildIndex, meshSphere } from './scene-index.js';

// Game 0.4.0.3, TransitionWay transforms 233304, 307156, 310313, 340612.
// These six-section scenes load between tiers. Each occupies a separate
// 24 m strip at least 40 m from the nearest in-tier navigation vertex.
const passages = [
  [261.5, 100.5],
  [61.2333, 3.8],
  [250.2333, 18.9333],
  [290.6333, 79.1833],
] as const;

// The scene uses Room_StartMenu #219839 for gameplay too. Its isolated
// survey covers the Astral Collider, the adjacent caves and the secret gate.
export function inColliderRoom(tier: number, x: number, z: number) {
  return tier === 1 && x >= 0 && x < 80 && z >= 0 && z < 55;
}

export type SceneryLayer = 'overview' | 'terrain';

export function isBackdrop(tier: number, x: number, z: number, layer: SceneryLayer) {
  // The current overview contains the native room. Suppress only the
  // terrain patches that would overlap it or the reconstructed fallback.
  if (layer === 'terrain' && inColliderRoom(tier, x, z)) return true;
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
  layer: SceneryLayer,
): Batch | null {
  let hidden: Uint8Array | undefined;
  for (let i = 0; i < xyz.length; i += 3) {
    if (!isBackdrop(tier, entry(xyz, i), entry(xyz, i + 2), layer)) continue;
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

// The original mesh pack omitted this entire hierarchy. Reuse the same
// clipped navigation, deck, backing and wall sections as the relief, in
// both room and overview renderers. Keep fixture footprints separate.
export function colliderRoom(tier: number, terrain: Terrain, ground: Ground): Batch[] {
  if (tier !== 1) return [];
  const { xyz, faces, floorCount, wallStart, propStart } = terrain;
  const floor: number[] = [],
    walls: number[] = [],
    fixtures: number[] = [];
  for (let i = 0; i < (terrain.altarEnd ?? propStart); i += 4) {
    const a = entry(faces, i) * 3;
    if (!inColliderRoom(tier, entry(xyz, a), entry(xyz, a + 1))) continue;
    const wall = i >= wallStart && i < propStart;
    const vertices = wall ? walls : i >= propStart ? fixtures : floor;
    for (let j = i; j < i + 3; j++) {
      const k = 3 * entry(faces, j);
      const y = entry(xyz, k + 2);
      let height = y;
      if (wall) height = y > 0 ? 3.85 : -0.14;
      else if (k < floorCount || (i >= propStart && y === 0)) height = navigationHeight(y);
      vertices.push(entry(xyz, k), height, entry(xyz, k + 1));
    }
  }
  wallSupport(terrain, ground, floor, (x, z) => inColliderRoom(tier, x, z));
  const result: Batch[] = [];
  for (const [vertices, kind] of [
    [floor, 2],
    [walls, 0],
    [fixtures, 5],
  ] as const) {
    if (!vertices.length) continue;
    const xyz = new Float32Array(vertices);
    const indices = Uint32Array.from({ length: xyz.length / 3 }, (_, i) => i);
    result.push({ xyz, indices, kind, spatial: buildIndex(xyz, indices), sphere: meshSphere(xyz) });
  }
  return result;
}
