import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { worldMaterials } from '../web/src/world.js';

test('world textures stream nearest first, share requests and release each resource once', async (t) => {
  const requested = [];
  const closed = [];
  const disposed = [];
  const oldLocation = globalThis.location;
  const oldBitmap = globalThis.createImageBitmap;
  t.onTestFinished(() => {
    if (oldLocation) globalThis.location = oldLocation;
    else delete globalThis.location;
    if (oldBitmap) globalThis.createImageBitmap = oldBitmap;
    else delete globalThis.createImageBitmap;
  });
  globalThis.location = { origin: 'https://example.org' };
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    const id = url.pathname.split('/').at(-1)[0];
    requested.push(id);

    return new Response(id);
  });
  globalThis.createImageBitmap = async (blob) => {
    const id = await blob.text();

    return { id, width: 16, height: 16, close: () => closed.push(id) };
  };

  const entries = [...'abcd'].map((id) => [id.repeat(64), null, [1, 1, 0, 0], 0]);
  const { promise, resolve } = Promise.withResolvers();
  let updates = 0;
  const stream = worldMaterials(
    entries,
    new AbortController().signal,
    () => {
      if (++updates === entries.length) resolve();
    },
    (image) => ({ image, dispose: () => disposed.push(image.id) }),
    (map) => ({
      uniforms: { surfaceMap: { value: map } },
      dispose: () => disposed.push('shader-' + map.image.id),
    }),
  );
  stream.begin();
  for (const [id, score] of [
    [0, 9],
    [1, 3],
    [2, 5],
    [3, 7],
    [3, 1],
  ])
    assert.equal(stream.material(id, score), null);
  stream.end();
  assert.equal(stream.streaming, true);
  assert.deepEqual(requested, ['d', 'b', 'c']);
  await promise;
  assert.deepEqual(requested, ['d', 'b', 'c', 'a']);
  assert.equal(stream.streaming, false);
  assert.equal(stream.missing, false);
  stream.begin();
  const first = stream.material(3, 1);
  assert.equal(first.uniforms.surfaceMap.value.image.id, 'd');
  assert.equal(stream.material(3, 3), first);
  stream.end();
  stream.dispose();
  stream.dispose();
  assert.deepEqual(requested, ['d', 'b', 'c', 'a']);
  assert.deepEqual(closed.sort(), ['a', 'b', 'c', 'd']);
  assert.deepEqual(disposed.sort(), ['a', 'b', 'c', 'd', 'shader-d']);
});
