import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test, vi } from 'vitest';
import { createCore } from '#atlas/core';

// Exercise the raw WASM ABI with deliberately missing trailing arguments.
function partial(entry: (...values: number[]) => number, ...values: number[]) {
  return entry(...values);
}

test('reject truncated marker records and accept the next valid frame', () => {
  const core = createCore();
  core.prepare(9);
  assert.equal(core.layout(0, 0), -1);
  const ptr = core.prepare(74);
  new Float64Array(core.memory.buffer, ptr, 74).set([320, 640]);
  assert.equal(core.layout(0, 0), 0);
});

test('reject invalid mesh vertices, partial faces and empty batches', () => {
  const core = createCore();
  const ptr = core.mesh_input(7);
  new Uint32Array(core.memory.buffer, ptr, 7).set([0, 0, 0, 0, 1, 2, 7]);
  assert.equal(core.mesh_vertices(3, 4), 0);
  assert.equal(core.mesh_vertices(3, 3), 0);
  assert.equal(core.mesh_bounds(0), 0);
});

test('reject partial tree records and oversized ray batches', () => {
  const core = createCore();
  core.tree_input(5);
  assert.equal(core.tree_build(3), 0);
  assert.equal(core.tree_build(6), 0);
  assert.equal(partial(core.ray_cast, core.ray_batch() + 1), -2);
});

test('reject invalid frame dimensions and out-of-bounds triangle spans', () => {
  const core = createCore();
  assert.equal(partial(core.begin_frame, 0, 0), 0);
  assert.equal(partial(core.begin_frame, -1, 2), 0);
  assert.notEqual(core.begin_frame(2, 3, 10, 1, 1, 1, 1, 0, 1, 0, 0, 0, 0, 0), 0);
  assert.equal(partial(core.triangle, 0, 2, 0, 1), 0);
});

test('scene flags are validated on every table replacement even at the same length', () => {
  const core = createCore();
  for (const [flags, expected] of [
    [1, 1],
    [1.5, -1],
    [16, -1],
    [0, 1],
  ] as const) {
    const ptr = core.scene_input(1);
    new Float64Array(core.memory.buffer, ptr, 14)[10] = flags;
    assert.equal(core.scene_ray(0, 0, 0, 0, 0, 1, 100, 70), expected);
  }
});

// Load the production bridge from a Pages-style subpath without making a network
// request. A distinct URL keeps each test independent of the ESM module cache.
async function loadRenderer(name: string, response: Response) {
  const url = new URL('https://atlas.invalid/dargroth-atlas/src/core.js?' + name);
  const hooks = registerHooks({
    load(id, context, next) {
      if (id === url.href)
        return { shortCircuit: true, format: 'module', source: readFileSync('web/src/core.js', 'utf8') };
      return next(id, context);
    },
  });
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(response);
  try {
    const loaded: unknown = await import(url.href);
    assert.ok(
      loaded && typeof loaded === 'object' && 'createCore' in loaded && typeof loaded.createCore === 'function',
    );
    loaded.createCore();
  } finally {
    hooks.deregister();
    request.mockRestore();
  }
}

const wasm = readFileSync('web/src/layout.wasm');

test('an HTTP failure is reported before the response is compiled', async () => {
  const response = new Response(wasm, { status: 503 });
  await assert.rejects(loadRenderer('unavailable', response), /layout\.wasm.*503/);
  assert.equal(response.bodyUsed, false);
});

// Rename two equal-length exports in a copy of the shipped binary. A valid
// module can still be incompatible with the renderer that requested it.
for (const [name, replacement, message] of [
  ['scene_select', 'scene_reject', /scene_select/],
  ['memory', 'layout', /memory/],
  ['layout', 'output', /layout.*2/],
] as const) {
  test('reject an incompatible WASM export before the first frame: ' + name, async () => {
    const bytes = Buffer.from(wasm);
    const offset = (key: string) => bytes.indexOf(String.fromCharCode(key.length) + key);
    const start = offset(name),
      other = offset(replacement);
    assert.ok(start >= 0);
    assert.equal(name.length, replacement.length);
    bytes.write(replacement, start + 1);
    if (other >= 0) bytes.write(name, other + 1);
    assert.ok(WebAssembly.validate(bytes));
    await assert.rejects(loadRenderer(name, new Response(bytes)), { name: 'LinkError', message });
  });
}
