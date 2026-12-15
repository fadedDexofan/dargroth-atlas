import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { localBatches } from '#atlas/local-models';

type Pack = Parameters<typeof localBatches>[0];
type Mesh = Pack['meshes'][number];
type Instance = Pack['instances'][number];

const bytes = (a: Float32Array | Uint32Array) => Buffer.from(a.buffer).toString('base64');
const mesh: Mesh = [
  bytes(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])),
  bytes(new Float32Array([0, 0, 1, 0, 0, 1])),
  bytes(new Uint32Array([0, 1, 2])),
];
const matrix = [1, 0, 0, 4, 0, 1, 0, 5, 0, 0, -1, 6];
const instance = (id: number): [number, number, number, number[], number[]] => [id, 0, 0, matrix, [2, 1, 0.25, 0]];
const pack: Pack = {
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
  assert.ok(batch);
  assert.deepEqual([...batch.owners], [0, 13, 14]);
  assert.deepEqual([...batch.indices], [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(Array.from(batch.xyz.subarray(0, 9)), [4, 5, 6, 5, 5, 6, 4, 6, 6]);
  assert.deepEqual(Array.from(batch.st.subarray(0, 6)), [0.25, 0, 2.25, 0, 0.25, 1]);
  assert.ok(result.furniture.has('1,2'));
});

test('other tiers, invalid mesh indices and missing textures cannot enter a batch', () => {
  assert.throws(() => localBatches(pack, 3, new Set([13])));
  assert.throws(() => localBatches({ ...pack, images: [] }, 1, new Set([13])));
  const broken: Mesh = [mesh[0], mesh[1], bytes(new Uint32Array([0, 1, 3]))];
  assert.throws(() => localBatches({ ...pack, meshes: [broken] }, 1, new Set([13])));
});

test('world-baked batches keep distinct cells and material passes', () => {
  const a: Instance = [...instance(13), 9, [2, 0, 5]];
  const b: Instance = [...instance(14), 9, [21, 0, 5]];
  const c: Instance = [...instance(15), 10, [2, 0, 5]];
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
  ] satisfies [number, number[]][]) {
    assert.throws(() => localBatches({ ...pack, instances: [[...instance(13), ...extra]] }, 1, selected));
  }
});

test('streamed container packs distinguish a missing body from an empty selection', async (t) => {
  const { localModels } = await import('#atlas/local-models');
  const { installArt } = await import('#atlas/art');
  const { gzipSync } = await import('node:zlib');
  const signal = new AbortController().signal;
  installArt({ models: true, keys: {}, sprites: [] });
  t.onTestFinished(() => installArt(null));
  let body: BodyInit | null = null;
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(body));
  assert.equal(await localModels(1, new Set(), signal, true), null);
  assert.equal(fetch.mock.calls.length, 0);
  const ids = new Set([13]);
  await assert.rejects(localModels(1, ids, signal, true));
  body = new Uint8Array(gzipSync(JSON.stringify(pack)));
  const { prepareModels } = await import('#atlas/local-models');
  const result = await localModels(1, ids, signal, true, (bytes, selected, tier) => {
    assert.ok(bytes instanceof ArrayBuffer, 'Send compressed bytes to the worker without a Blob URL');
    return prepareModels(bytes, selected, tier);
  });
  assert.ok(result && 'textures' in result);
  assert.deepEqual(result.textures, [['texture', undefined]]);
  assert.deepEqual([...result.found], [13]);
  assert.equal(result.images.size, 0);
});

test('container mesh bytes and validation agree with and without native Base64', (t) => {
  const original = Object.getOwnPropertyDescriptor(Uint8Array, 'fromBase64');
  t.onTestFinished(() => {
    if (original) Object.defineProperty(Uint8Array, 'fromBase64', original);
    else Reflect.deleteProperty(Uint8Array, 'fromBase64');
  });
  const decode = vi.fn((text: string) => Uint8Array.from(atob(text), (s) => s.charCodeAt(0)));
  const ids = new Set([13]);
  const read = (data: Mesh) => localBatches({ ...pack, meshes: [data] }, 1, ids);
  const expected = read(mesh);
  for (const value of [undefined, decode]) {
    Object.defineProperty(Uint8Array, 'fromBase64', { configurable: true, value });
    assert.deepEqual(read(mesh), expected);
    assert.throws(() => read(['!', mesh[1], mesh[2]]));
    assert.throws(() => read([mesh[0], 'AA==', mesh[2]]));
    assert.throws(() => read([bytes(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, NaN])), mesh[1], mesh[2]]));
    assert.throws(() => read([mesh[0], bytes(new Float32Array([0, 0, 1, 0, 0, Infinity])), mesh[2]]));
    assert.throws(() => read([mesh[0], mesh[1], bytes(new Uint32Array([0, 1, 3]))]));
  }
  assert.deepEqual(
    decode.mock.calls.slice(0, 3),
    mesh.map((text) => [text]),
  );
});

test('container packs reject non-string mesh bytes before decoding', async () => {
  const { prepareModels } = await import('#atlas/local-models');
  const { gzipSync } = await import('node:zlib');
  const invalid = { ...pack, meshes: [[[mesh[0]], mesh[1], mesh[2]]] };
  const payload = Uint8Array.from(gzipSync(JSON.stringify(invalid)));
  await assert.rejects(prepareModels(payload.buffer, new Set([13]), 1), /Invalid model pack/);
});
