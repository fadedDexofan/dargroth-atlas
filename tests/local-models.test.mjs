import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { localBatches } from '../web/src/local-models.js';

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
  assert.deepEqual(Array.from(batch.xyz.subarray(0, 9)), [4, 5, 6, 5, 5, 6, 4, 6, 6]);
  assert.deepEqual(Array.from(batch.st.subarray(0, 6)), [0.25, 0, 2.25, 0, 0.25, 1]);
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
    assert.throws(() => localBatches({ ...pack, instances: [[...instance(13), ...extra]] }, 1, selected));
  }
});

test('streamed container packs distinguish a missing body from an empty selection', async (t) => {
  const { localModels } = await import('../web/src/local-models.js');
  const { installArt } = await import('../web/src/art.js');
  const { gzipSync } = await import('node:zlib');
  const signal = new AbortController().signal;
  installArt({ models: true });
  t.onTestFinished(() => installArt(null));
  let body = null;
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(body));
  assert.equal(await localModels(1, new Set(), signal, true), null);
  assert.equal(fetch.mock.calls.length, 0);
  const ids = new Set([13]);
  await assert.rejects(localModels(1, ids, signal, true));
  body = gzipSync(JSON.stringify(pack));
  const result = await localModels(1, ids, signal, true);
  assert.deepEqual(result.textures, [['texture', undefined]]);
  assert.deepEqual([...result.found], [13]);
  assert.equal(result.images.size, 0);
});
