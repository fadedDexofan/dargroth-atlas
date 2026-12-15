import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { worldMaterials } from '#atlas/world';

function imageId(image: ImageBitmap) {
  assert.ok('id' in image && typeof image.id === 'string');
  return image.id;
}

test('world textures stream nearest first, share requests and release each resource once', async (t) => {
  const requested: string[] = [];
  const closed: string[] = [];
  const disposed: string[] = [];
  t.onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  vi.stubGlobal('location', { origin: 'https://example.org' });
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    assert.ok(url instanceof URL);
    const id = url.pathname.split('/').at(-1)?.[0];
    assert.ok(id);
    requested.push(id);

    return new Response(id);
  });
  vi.stubGlobal('createImageBitmap', async (blob: Blob) => {
    const id = await blob.text();

    return { id, width: 16, height: 16, close: () => closed.push(id) };
  });

  const entries: Parameters<typeof worldMaterials>[0][number][] = ['a', 'b', 'c', 'd'].map((id) => [
    id.repeat(64),
    null,
    [1, 1, 0, 0],
    0,
  ]);
  let resolve: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  let updates = 0;
  const stream = worldMaterials(
    entries,
    new AbortController().signal,
    () => {
      if (++updates === entries.length) resolve();
    },
    (image) => ({ image, dispose: () => disposed.push(imageId(image)) }),
    (map) => ({
      uniforms: { surfaceMap: { value: map } },
      dispose: () => disposed.push('shader-' + imageId(map.image)),
    }),
  );
  stream.begin();
  for (const [id, score] of [
    [0, 9],
    [1, 3],
    [2, 5],
    [3, 7],
    [3, 1],
  ] as const)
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
  assert.ok(first);
  assert.equal(imageId(first.uniforms.surfaceMap.value.image), 'd');
  assert.equal(stream.material(3, 3), first);
  stream.end();
  stream.dispose();
  stream.dispose();
  assert.deepEqual(requested, ['d', 'b', 'c', 'a']);
  assert.deepEqual(closed.sort(), ['a', 'b', 'c', 'd']);
  assert.deepEqual(disposed.sort(), ['a', 'b', 'c', 'd', 'shader-d']);
});
