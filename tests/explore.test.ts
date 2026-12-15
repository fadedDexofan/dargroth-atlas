import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { terrain } from '#atlas/surface';
import { reliefTile, navigation } from '#atlas/walk';

import { entry } from '#atlas/entry';
import { data, geometry, places, survey } from '#tests/geometry-fixture';

const read = (name: string) => readFileSync(new URL('../web/data/v0.4/' + name, import.meta.url));
function room(value: unknown): value is [string, number, number, number] {
  return (
    Array.isArray(value) && value.length === 4 && typeof value[0] === 'string' && value.slice(1).every(Number.isFinite)
  );
}

test('walk follows slopes, slides at the edge and cannot hop to a stacked floor or across a gap', () => {
  const rect = (left: number, right: number, y1: number, y2: number) => [
    left,
    0,
    y1,
    right,
    0,
    y2,
    right,
    5,
    y2,
    left,
    5,
    y1,
  ];
  const nav = navigation({
    xyz: [...rect(0, 4, 0, 2), ...rect(0, 4, 6, 6), ...rect(4.5, 6, 2, 2)],
    floorCount: 36,
    faces: [0, 1, 2, 0, 0, 2, 3, 0, 4, 5, 6, 0, 4, 6, 7, 0, 8, 9, 10, 0, 8, 10, 11, 0],
  });
  assert.equal(nav.ground(2, 2, 0), 1);
  assert.equal(nav.ground(2, 2, 5.9), 6);
  assert.equal(nav.ground(4.15, 1, 2), null);
  assert.equal(nav.ground(3, 1, 4, 0.34), null);
  const [x, y, z] = nav.advance([0.2, 0.1, 1], 5.5, 1.5);
  assert.ok(x <= 4 && x > 3.9 && y > 1.9 && z > 2.4);
  assert.deepEqual(nav.snap(-4, 2, 6), [0, 6, 2]);
});
for (const tier of [1, 2, 3, 4]) {
  test('tier ' + tier + ' has valid room streams with local indices and walkable route starts', () => {
    const manifest = data('rooms-' + tier);
    assert.ok(Array.isArray(manifest) && manifest.every(room));
    let count = 0;
    for (const [name, x, z, length] of manifest) {
      if (name === 'relief') {
        assert.equal(length, 0);
        const src = geometry(tier);
        const batches = reliefTile(terrain(src.data, src.terrainMask, survey(tier)), x, z);
        assert.ok((batches.get(0)?.length ?? 0) > 90);
        assert.ok((batches.get(2)?.length ?? 0) > 0);
        for (const vertices of batches.values()) {
          assert.equal(vertices.length % 9, 0);
          assert.ok(vertices.every(Number.isFinite));
        }

        continue;
      }

      assert.equal(name, 'rooms-' + tier + '-' + x / 64 + '-' + z / 64 + '.bin');
      const blob = read(name);
      assert.equal(blob.length, length);
      const buf = gunzipSync(blob);
      assert.equal(buf.toString('ascii', 0, 4), 'ATX1');
      assert.equal(buf.readUInt32LE(4), tier);
      let offset = 8;
      while (offset < buf.length) {
        const kind = buf.readInt16LE(offset + 4),
          n = buf.readUInt16LE(offset + 6),
          m = buf.readUInt32LE(offset + 8);
        assert.ok(n >= 3 && m > 0 && kind >= 0 && kind <= 6);
        offset += 12 + 6 * n;
        for (let k = 0; k < m * 3; k++, offset += 2)
          if (buf.readUInt16LE(offset) >= n) assert.fail('bad index ' + name);
        count += m;
      }

      assert.equal(offset, buf.length);
    }

    assert.ok(count > 0);
    const geo = geometry(tier);
    const nav = navigation(terrain(geo.data, geo.terrainMask, survey(tier)));
    for (const [x, z, title] of entry(places().routes, tier - 1)) {
      const p = nav.snap(x, z);
      assert.ok(p && p.every(Number.isFinite), title);
      assert.ok(nav.ground(p[0], p[2], p[1], 0.1) !== null, title);
      assert.ok(
        manifest.some(([, u, v]) => Math.abs(u + 32 - p[0]) < 43 && Math.abs(v + 32 - p[2]) < 43),
        title,
      );
    }
  });
}
