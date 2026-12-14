import { test } from 'vitest';
import assert from 'node:assert/strict';
import { rooms } from '#atlas/rooms';

test('ATX2 keeps sub-centimetre float coordinates and the winding of odd-sized batches', () => {
  const p = Buffer.alloc(8 + 56 * 2);
  p.write('ATX2');
  p.writeUInt32LE(3, 4);
  const coords = new Float32Array([13.125, 0, 0, 13.1251, 0, 0, 13.125, 0.0001, 0]);
  for (const start of [8, 64]) {
    p.writeInt16LE(2, start + 4);
    p.writeUInt16LE(3, start + 6);
    p.writeUInt32LE(1, start + 8);
    Buffer.from(coords.buffer).copy(p, start + 12);
    p.writeUInt16LE(2, start + 48);
    p.writeUInt16LE(1, start + 52);
  }

  let count = 0;
  rooms(p.buffer, 3, (xyz, faces, kind) => {
    assert.deepEqual(xyz, coords);
    assert.deepEqual([...faces], [2, 0, 1]);
    assert.equal(kind, 2);
    count++;
  });
  assert.equal(count, 2);
  assert.throws(() => rooms(p.buffer, 2, () => {}), /ATX/);
});

test('ATX1 still decodes centimetre grid coordinates in the shared loader', () => {
  const p = Buffer.alloc(8 + 12 + 18 + 6);
  p.write('ATX1');
  p.writeUInt32LE(1, 4);
  p.writeUInt16LE(3, 14);
  p.writeUInt32LE(1, 16);
  p.writeInt16LE(-25, 20);
  p.writeInt16LE(50, 22);
  p.writeInt16LE(75, 24);
  let value: number[] | undefined;
  rooms(p.buffer, 1, (xyz) => (value = Array.from(xyz.subarray(0, 3))));
  assert.deepEqual(value, [-0.5, 1, 1.5]);
});
