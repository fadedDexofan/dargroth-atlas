import assert from 'node:assert/strict';
import { test } from 'vitest';
import { createCore } from '../web/src/core.js';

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
  assert.equal(core.ray_cast(core.ray_batch() + 1), -2);
});

test('reject invalid frame dimensions and out-of-bounds triangle spans', () => {
  const core = createCore();
  assert.equal(core.begin_frame(0, 0), 0);
  assert.equal(core.begin_frame(-1, 2), 0);
  assert.notEqual(core.begin_frame(2, 3, 10, 1, 1, 1, 1, 0, 1, 0, 0, 0, 0, 0), 0);
  assert.equal(core.triangle(0, 2, 0, 1), 0);
});

test('scene flags are validated on every table replacement even at the same length', () => {
  const core = createCore();
  for (const [flags, expected] of [
    [1, 1],
    [1.5, -1],
    [16, -1],
    [0, 1],
  ]) {
    const ptr = core.scene_input(1);
    new Float64Array(core.memory.buffer, ptr, 14)[10] = flags;
    assert.equal(core.scene_ray(0, 0, 0, 0, 0, 1, 100, 70), expected);
  }
});
