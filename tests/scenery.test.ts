import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { test } from 'vitest';
import { entry } from '#atlas/entry';
import { rooms } from '#atlas/rooms';
import { buildIndex, meshSphere } from '#atlas/scene-index';
import { inColliderRoom, isBackdrop, playableScenery } from '#atlas/scenery';
import { createRoomLoader, type Batch } from '#atlas/room-worker';
import { geometry } from '#tests/geometry-fixture';

function batch(xyz: Batch['xyz'], indices: Batch['indices'], kind: number): Batch {
  return { xyz, indices, kind, spatial: buildIndex(xyz, indices), sphere: meshSphere(xyz) };
}

function covers(batches: Batch[], kind: number, x: number, z: number, low: number, high: number) {
  for (const { kind: material, xyz, indices } of batches) {
    if (material !== kind) continue;
    for (let i = 0; i < indices.length; i += 3) {
      const a = entry(indices, i) * 3;
      const b = entry(indices, i + 1) * 3;
      const c = entry(indices, i + 2) * 3;
      const ax = entry(xyz, a),
        az = entry(xyz, a + 2);
      const bx = entry(xyz, b),
        bz = entry(xyz, b + 2);
      const cx = entry(xyz, c),
        cz = entry(xyz, c + 2);
      const area = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (!area) continue;
      const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / area;
      const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / area;
      const w = 1 - u - v;
      if (Math.min(u, v, w) < 0) continue;
      const y = u * entry(xyz, a + 1) + v * entry(xyz, b + 1) + w * entry(xyz, c + 1);
      if (y >= low - 0.0001 && y <= high) return true;
    }
  }
  return false;
}

// 0.4.0.3 scene transform IDs and measured ATX triangle counts. Each
// TransitionWay has six sections and no walkable surface in the tier.
test.each([
  [1, 233304, 261.5, 100.5, 1882],
  [2, 307156, 61.2333, 3.8, 1805],
  [3, 310313, 250.2333, 18.9333, 1782],
  [4, 340612, 290.6333, 79.1833, 1717],
] as const)('tier %i leaves TransitionWay #%i out of the overview', async (tier, _id, x, z, sections) => {
  const g = geometry(tier);
  for (const id of g.terrainMask) {
    const face = entry(g.data, id);
    for (let i = 2; i < face.length; i += 2) {
      assert.ok(Math.hypot(entry(face, i) / 100 - x, entry(face, i + 1) / 100 - z) > 40);
    }
  }
  const loader = createRoomLoader(tier, new AbortController().signal);
  for (const layer of ['overview', 'terrain'] as const) {
    const compressed = readFileSync(new URL('../web/data/v0.4/' + layer + '-' + tier + '.bin', import.meta.url));
    const payload = gunzipSync(compressed);
    const parts: Batch[] = [];
    rooms(Uint8Array.from(payload).buffer, tier, (xyz, indices, kind) => parts.push(batch(xyz, indices, kind)));
    const count = (parts: Batch[]) => parts.reduce((n, part) => n + part.indices.length / 3, 0);
    const total = count(parts);
    const shown = await loader.scenery(Uint8Array.from(compressed).buffer, layer);
    // The isolated terrain patches overlap the native room; the native overview does not.
    const removed = layer === 'overview' ? sections : tier === 1 ? 475 : 0;
    if (layer === 'overview' && tier === 1) {
      assert.ok(covers(shown, 2, 44.875, 19.625, 0.02, 0.03), 'missing native Collider floor');
      assert.ok(covers(shown, 11, 44.5318, 18.8229, 0.1, 0.2), 'missing native Collider console');
      assert.ok(covers(shown, 11, 45.5, 20.5, 3.8, 4.0), 'missing native Collider capsule');
    }
    assert.equal(total - count(shown), removed);
    assert.equal(count(parts), total);
    for (const { xyz, indices, spatial } of shown) {
      assert.equal(spatial.faces.length * 3, indices.length);
      for (let i = 0; i < xyz.length; i += 3) {
        const px = entry(xyz, i),
          pz = entry(xyz, i + 2);
        if (Math.abs(px - x) < 13 && Math.abs(pz - z) < 7) assert.fail('Transition remnant');
        if (layer === 'terrain' && inColliderRoom(tier, px, pz)) assert.fail('overlapping Collider terrain');
      }
    }
  }
});

test('mixed batches keep crossing faces and rebuild picking, fit vertices and bounds', () => {
  const source = batch(
    new Float32Array([11, 0, 11, 12, 0, 12, 11, 0, 12, 245, 0, 196, 246, 0, 196, 245, 0, 197]),
    new Uint16Array([0, 1, 2, 3, 4, 5, 2, 3, 4]),
    2,
  );
  const original = structuredClone(source);
  const kept = playableScenery(1, source.xyz, source.indices, source.kind, 'terrain');
  assert.ok(kept);
  assert.deepEqual(source, original);
  assert.equal(kept.indices.length, 6);
  assert.equal(kept.xyz.length, 12);
  assert.deepEqual(kept.spatial, buildIndex(kept.xyz, kept.indices));
  assert.deepEqual(kept.sphere, meshSphere(kept.xyz));
  const unfiltered = playableScenery(2, source.xyz, source.indices, source.kind, 'terrain');
  assert.equal(unfiltered?.indices, source.indices);
  assert.equal(unfiltered?.xyz, source.xyz);
  assert.deepEqual(unfiltered, source);
  assert.equal(isBackdrop(1, 247.5, 198.5, 'overview'), false); // DeepTower
  assert.equal(isBackdrop(1, 217.5, 298.5, 'overview'), false); // random room group
});
