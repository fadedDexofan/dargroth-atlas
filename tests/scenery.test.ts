import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { test } from 'vitest';
import { entry } from '#atlas/entry';
import { rooms } from '#atlas/rooms';
import { buildIndex, meshSphere } from '#atlas/scene-index';
import { isBackdrop, playableScenery } from '#atlas/scenery';
import type { Batch } from '#atlas/room-worker';
import { geometry } from '#tests/geometry-fixture';

function batch(xyz: Batch['xyz'], indices: Batch['indices'], kind: number): Batch {
  return { xyz, indices, kind, spatial: buildIndex(xyz, indices), sphere: meshSphere(xyz) };
}

// 0.4.0.2 scene transform IDs and measured ATX triangle counts. Each
// TransitionWay has six sections and no walkable surface in the tier.
test.each([
  [1, 233304, 261.5, 100.5, 1902],
  [2, 307140, 61.2333, 3.8, 1807],
  [3, 310305, 250.2333, 18.9333, 1781],
  [4, 340884, 290.6333, 79.1833, 1716],
] as const)('tier %i leaves TransitionWay #%i out of the overview', (tier, _id, x, z, sections) => {
  const g = geometry(tier);
  for (const id of g.terrainMask) {
    const face = entry(g.data, id);
    for (let i = 2; i < face.length; i += 2) {
      assert.ok(Math.hypot(entry(face, i) / 100 - x, entry(face, i + 1) / 100 - z) > 40);
    }
  }
  for (const layer of ['overview', 'terrain']) {
    const payload = gunzipSync(
      readFileSync(new URL('../web/data/v0.4/' + layer + '-' + tier + '.bin', import.meta.url)),
    );
    const parts: Batch[] = [];
    rooms(Uint8Array.from(payload).buffer, tier, (xyz, indices, kind) => parts.push(batch(xyz, indices, kind)));
    const count = (parts: Batch[]) => parts.reduce((n, part) => n + part.indices.length / 3, 0);
    const total = count(parts);
    const shown = parts.map((p) => playableScenery(tier, p.xyz, p.indices, p.kind)).filter((p) => p !== null);
    // Room_StartMenu #219839 includes 83 visible remnants and 493 survey triangles.
    const removed = layer === 'overview' ? sections + (tier === 1 ? 83 : 0) : tier === 1 ? 493 : 0;
    assert.equal(total - count(shown), removed);
    assert.equal(count(parts), total);
    for (const { xyz, indices, spatial } of shown) {
      assert.equal(spatial.faces.length * 3, indices.length);
      for (let i = 0; i < xyz.length; i += 3) {
        const px = entry(xyz, i),
          pz = entry(xyz, i + 2);
        if (Math.abs(px - x) < 13 && Math.abs(pz - z) < 7) assert.fail('Transition remnant');
        if (tier === 1 && px < 90 && pz < 60) assert.fail('Menu remnant');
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
  const kept = playableScenery(1, source.xyz, source.indices, source.kind);
  assert.ok(kept);
  assert.deepEqual(source, original);
  assert.equal(kept.indices.length, 6);
  assert.equal(kept.xyz.length, 12);
  assert.deepEqual(kept.spatial, buildIndex(kept.xyz, kept.indices));
  assert.deepEqual(kept.sphere, meshSphere(kept.xyz));
  const unfiltered = playableScenery(2, source.xyz, source.indices, source.kind);
  assert.equal(unfiltered?.indices, source.indices);
  assert.equal(unfiltered?.xyz, source.xyz);
  assert.deepEqual(unfiltered, source);
  assert.equal(isBackdrop(1, 247.5, 198.5), false); // DeepTower
  assert.equal(isBackdrop(1, 217.5, 298.5), false); // random room group
});
