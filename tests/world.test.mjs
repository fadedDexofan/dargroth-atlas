import test from 'node:test';
import assert from 'node:assert/strict';
import { worldRoom } from '../docs/src/rooms.js';
import { createRoomLoader } from '../docs/src/room-worker.js';
import { gzipSync } from 'node:zlib';
import { worldFile } from '../docs/src/world.js';

function tile() {
  const b = new ArrayBuffer(8 + 44 + 40 + 18);
  const d = new DataView(b);
  d.setUint32(0, 0x41545731);
  d.setUint32(4, 3, true);
  d.setUint16(8, 410, true);
  d.setUint8(10, 2);
  d.setUint8(11, 1);
  [4, 6, 3].forEach((n, i) => d.setUint32(12 + 4 * i, n, true));
  [10, -1, 23, 0, 1, 0.5, 0.25].forEach((n, i) => d.setFloat32(24 + 4 * i, n, true));
  new Int16Array(b, 52, 20).set([0, 0, 0, 0, 0, 2, 0, 0, 4, 0, 0, 0, -2, 0, -4, 2, 0, -2, 4, -4]);
  new Uint16Array(b, 92).set([0, 1, 2, 2, 1, 3, 0, 1, 3]);

  return b;
}

test('Live world restores Unity coordinates and UVs, indexing only full geometry for picking', async () => {
  const loader = createRoomLoader(3, new AbortController().signal);
  const [p] = await loader.decode(gzipSync(new Uint8Array(tile())));
  assert.deepEqual([p.kind, p.surface, p.small, p.count, p.lod], [2, 410, 1, 6, 3]);
  assert.deepEqual([...p.xyz], [10, -1, 23, 11, -1, 23, 10, -1, 22, 11, -1, 22]);
  assert.deepEqual([...p.st], [0, 1, 1, 1, 0, 0, 1, 0]);
  assert.deepEqual([...p.indices.slice(p.count)], [0, 1, 3]);
  assert.equal(p.spatial.faces.length, 2);
});

test('Live world rejects wrong tiers, truncated data and invalid detail indices', async () => {
  const reject = () => assert.fail('published a corrupt batch');
  assert.throws(() => worldRoom(tile(), 4, reject), /Invalid world tile/);
  assert.throws(() => worldRoom(tile().slice(0, -1), 3, reject), /Invalid world batch/);
  const b = tile(),
    d = new DataView(b);
  d.setUint16(108, 4, true);
  assert.throws(() => worldRoom(b, 3, reject), /Invalid world index/);
  d.setFloat32(44, NaN, true);
  assert.throws(() => worldRoom(b, 3, reject), /Invalid world batch/);
  await assert.rejects(worldFile('../state'), /Invalid world file/);
});
