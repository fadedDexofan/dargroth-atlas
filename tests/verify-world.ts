// Run on build_world.py's staging directory before packaging. This uses the
// actual browser decoder and never imports game resources into the checkout.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { worldRoom } from '#atlas/rooms';
import { record, rows as numberRows } from '#tests/geometry-fixture';

const root = process.argv[2];
if (!root) throw Error('Usage: node tests/verify-world.ts STAGING_DIRECTORY');
const file = (name: string) => readFileSync(join(root, name));
function read(name: string) {
  const value: unknown = JSON.parse(file(name).toString('utf8'));
  assert.ok(record(value), name);
  return value;
}

const world = read('World/index.json');
assert.ok(Array.isArray(world.tiers));
const offsets = world.contacts ?? {};
assert.ok(record(offsets));
assert.equal(world.version, 1);
assert.equal(world.tiers.length, 4);

function verified(key: string) {
  assert.match(key, /^[a-f0-9]{64}$/);
  const data = file('World/' + key + '.bin');
  assert.equal(createHash('sha256').update(data).digest('hex'), key);

  return data;
}

const pending = new Set(Object.keys(offsets));
let spans = 0;
function tiles(value: unknown): value is [string, unknown, unknown, number][] {
  return (
    Array.isArray(value) &&
    value.every(
      (row: unknown) => Array.isArray(row) && typeof row[0] === 'string' && Number.isSafeInteger(row[3]),
    )
  );
}

const tiers: unknown[] = world.tiers;
for (const [index, rows] of tiers.entries()) {
  assert.ok(tiles(rows));
  const tier = index + 1;
  const meta = read('tier' + tier + '.json');
  assert.ok(record(meta.counts));
  assert.deepEqual(rows, meta.tiles);
  let full = 0,
    far = 0;
  const materials = new Set<number>();
  for (const [key, , , size] of rows) {
    const data = verified(key);
    assert.equal(data.length, size);
    const bytes = gunzipSync(data);
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const contacts = offsets[key] ?? [];
    assert.ok(numberRows(contacts));
    const original: Float32Array[] = [];
    if (contacts.length) {
      assert(pending.delete(key));
      spans += contacts.length;
      worldRoom(buffer, tier, (xyz) => original.push(xyz));
    }

    let batch = 0;
    worldRoom(
      buffer,
      tier,
      (xyz, _indices, _kind, { st, surface, count, lod }) => {
        assert(xyz.every(Number.isFinite) && st.every(Number.isFinite));
        if (contacts.length) {
          const raw = original[batch++];
          assert.ok(raw && raw.length === xyz.length);
          for (let i = 0; i < xyz.length; i += 3) {
            assert.equal(xyz[i], raw[i]);
            assert.equal(xyz[i + 2], raw[i + 2]);
            const before = raw[i + 1];
            const after = xyz[i + 1];
            assert.ok(before !== undefined && after !== undefined);
            const drop = before - after;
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
const images = new Set<string>();
assert.ok(record(world.surfaces) || Array.isArray(world.surfaces));
const surfaces: unknown[] = Object.values(world.surfaces);
for (const surface of surfaces) {
  assert.ok(Array.isArray(surface) && typeof surface[0] === 'string');
  images.add(surface[0]);
  if (surface[1]) {
    assert.ok(typeof surface[1] === 'string');
    images.add(surface[1]);
  }
}

for (const key of images) verified(key);
console.log({ images: images.size });
