// Run on build_world.py's staging directory before packaging. This uses the
// actual browser decoder and never imports game resources into the checkout.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { worldRoom } from '../docs/src/rooms.js';

const root = process.argv[2];
if (!root) throw Error('Usage: node tests/verify-world.mjs STAGING_DIRECTORY');
const file = (name) => readFileSync(join(root, name));
const world = JSON.parse(file('World/index.json'));
assert.equal(world.version, 1);
assert.equal(world.tiers.length, 4);

function verified(key) {
  assert.match(key, /^[a-f0-9]{64}$/);
  const data = file('World/' + key + '.bin');
  assert.equal(createHash('sha256').update(data).digest('hex'), key);

  return data;
}

for (const [index, rows] of world.tiers.entries()) {
  const tier = index + 1;
  const meta = JSON.parse(file('tier' + tier + '.json'));
  assert.deepEqual(rows, meta.tiles);
  let full = 0,
    far = 0;
  const materials = new Set();
  for (const [key, , , size] of rows) {
    const data = verified(key);
    assert.equal(data.length, size);
    const bytes = gunzipSync(data);
    worldRoom(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      tier,
      (xyz, indices, kind, { st, surface, count, lod }) => {
        assert(xyz.every(Number.isFinite) && st.every(Number.isFinite));
        if (surface !== 65535) materials.add(surface);
        full += count / 3;
        far += (lod || count) / 3;
      },
    );
  }

  assert.equal(full, meta.counts.triangles);
  assert.deepEqual(
    [...materials].sort((a, b) => a - b),
    meta.materials,
  );
  console.log({ tier, tiles: rows.length, triangles: full, distantTriangles: far });
}

const images = new Set();
for (const [base, detail] of Object.values(world.surfaces)) {
  images.add(base);
  if (detail) images.add(detail);
}

for (const key of images) verified(key);
console.log({ images: images.size });
