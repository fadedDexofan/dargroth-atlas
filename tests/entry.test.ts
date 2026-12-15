import assert from 'node:assert/strict';
import { test } from 'vitest';
import { entry, required } from '#atlas/entry';

test('indexed reads preserve zero coordinates, empty labels and explicit null values', () => {
  const coordinates = new Float32Array([8, 0, -3]);
  assert.equal(entry(coordinates, 0), 8);
  assert.equal(entry(coordinates, 1), 0);
  assert.equal(entry(coordinates, 2), -3);
  assert.equal(entry([''], 0), '');
  assert.equal(entry([null], 0), null);
  assert.equal(entry([false], 0), false);
});

test('missing entries identify the invalid index and the source length', () => {
  const values = new Uint16Array([1, 2]);
  for (const index of [-1, 0.5, 2]) {
    assert.throws(() => entry(values, index), {
      name: 'RangeError',
      message: `Missing entry ${index} in a sequence of length 2`,
    });
  }
  assert.throws(() => entry(new Array<number>(1), 0), RangeError);
  assert.throws(() => entry([undefined], 0), RangeError);
});

test('buffer reads distinguish a zero value from a missing element', () => {
  const indices = new Uint32Array([0]);
  assert.equal(required(indices[0]), 0);
  assert.throws(() => required(indices[1]), RangeError);
});
