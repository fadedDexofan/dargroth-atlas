import test from 'node:test';
import assert from 'node:assert/strict';
import { localBatches } from '../docs/src/local-models.js';

const bytes = (a) => Buffer.from(a.buffer).toString('base64');
const mesh = [
  bytes(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])),
  bytes(new Float32Array([0, 0, 1, 0, 0, 1])),
  bytes(new Uint32Array([0, 1, 2])),
];
const matrix = [1, 0, 0, 4, 0, 1, 0, 5, 0, 0, -1, 6];
const instance = (id) => [id, 0, 0, matrix, [2, 1, 0.25, 0]];
const pack = {
  version: 1,
  tier: 1,
  images: ['texture'],
  meshes: [mesh],
  instances: [0, 13, 14, 15].map(instance),
  furniture: [[1, 2]],
};

test('Unity instances retain UV transforms, housing and separate section owners', () => {
  const result = localBatches(pack, 1, new Set([13, 14]));
  assert.deepEqual([...result.found], [13, 14]);
  assert.equal(result.batches.length, 1);
  const batch = result.batches[0];
  assert.deepEqual([...batch.owners], [0, 13, 14]);
  assert.deepEqual([...batch.indices], [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual([...batch.xyz.slice(0, 9)], [4, 5, 6, 5, 5, 6, 4, 6, 6]);
  assert.deepEqual([...batch.st.slice(0, 6)], [0.25, 0, 2.25, 0, 0.25, 1]);
  assert.ok(result.furniture.has('1,2'));
});

test('other tiers, invalid mesh indices and missing textures cannot enter a batch', () => {
  assert.throws(() => localBatches(pack, 3, new Set([13])));
  assert.throws(() => localBatches({ ...pack, images: [] }, 1, new Set([13])));
  const broken = [mesh[0], mesh[1], bytes(new Uint32Array([0, 1, 3]))];
  assert.throws(() => localBatches({ ...pack, meshes: [broken] }, 1, new Set([13])));
});

test('world-baked batches keep distinct cells and material passes', () => {
  const a = [...instance(13), 9, [2, 0, 5]];
  const b = [...instance(14), 9, [21, 0, 5]];
  const c = [...instance(15), 10, [2, 0, 5]];
  const selected = new Set([13, 14, 15]);
  const loaded = localBatches({ ...pack, instances: [a, b, c] }, 1, selected);
  assert.deepEqual(
    loaded.batches.map((batch) => batch.kind),
    [9, 9, 10],
  );
  assert.deepEqual(
    loaded.batches.map((batch) => batch.owners[0]),
    [13, 14, 15],
  );
  for (const extra of [
    [9, [0, 1, NaN]],
    [9, [0]],
    [98, [1, 2, 3]],
  ]) {
    assert.throws(() =>
      localBatches({ ...pack, instances: [[...instance(13), ...extra]] }, 1, selected),
    );
  }
});
