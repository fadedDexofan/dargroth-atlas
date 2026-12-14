// Run on build_world.py's staging directory before packaging. This uses the
// actual browser decoder and never imports game resources into the checkout.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { worldRoom } from '../web/src/rooms.js';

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

const pending = new Set(Object.keys(world.contacts ?? {}));
let spans = 0;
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
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const contacts = world.contacts?.[key] ?? [];
    const original = [];
    if (contacts.length) {
      assert(pending.delete(key));
      spans += contacts.length;
      worldRoom(buffer, tier, (xyz) => original.push(xyz));
    }

    let batch = 0;
    worldRoom(
      buffer,
      tier,
      (xyz, indices, kind, { st, surface, count, lod }) => {
        assert(xyz.every(Number.isFinite) && st.every(Number.isFinite));
        if (contacts.length) {
          const raw = original[batch++];
          for (let i = 0; i < xyz.length; i += 3) {
            assert.equal(xyz[i], raw[i]);
            assert.equal(xyz[i + 2], raw[i + 2]);
            const drop = raw[i + 1] - xyz[i + 1];
            assert(drop >= 0 && drop <= 1.25001);
          }
        }

        if (surface !== 65535) materials.add(surface);
        full += count / 3;
        far += (lod || count) / 3;
      },
      contacts,
    );
  }

  assert.equal(full, meta.counts.triangles);
  assert.deepEqual(
    [...materials].sort((a, b) => a - b),
    meta.materials,
  );
  console.log({ tier, tiles: rows.length, triangles: full, distantTriangles: far });
}

assert.deepEqual([...pending], []);
console.log({ contactRanges: spans });
const images = new Set();
for (const [base, detail] of Object.values(world.surfaces)) {
  images.add(base);
  if (detail) images.add(detail);
}

for (const key of images) verified(key);
console.log({ images: images.size });
