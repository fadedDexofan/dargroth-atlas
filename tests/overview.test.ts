import * as T from '#atlas/three';
import { compactOverview, overview, surveyOverview } from '#atlas/overview';
import { buildIndex } from '#atlas/scene-index';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { test } from 'vitest';
import { entry } from '#atlas/entry';
import { rooms, worldRoom } from '#atlas/rooms';
import { worldManifest } from '#tests/geometry-fixture';

const root = new URL('../web/data/v0.4/', import.meta.url);
const { tiers, contacts } = worldManifest(new URL('world/', root));

function unpack(blob: Buffer) {
  const data = gunzipSync(blob);
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
}

for (const [index, tiles] of tiers.entries()) {
  const tier = index + 1;
  test('tier ' + tier + ' distant scenery covers the playable world within the ATX1 budget', () => {
    const compressed = readFileSync(new URL('overview-' + tier + '.bin', root));
    assert.ok(compressed.length <= 3500000);
    const cells = new Set<string>();
    const materials = new Set<number>();
    const caves: { xyz: Float32Array | Int16Array; indices: Uint16Array }[] = [];
    let count = 0,
      low = Infinity,
      high = -Infinity,
      walls = 0,
      floors = 0;
    rooms(unpack(compressed), tier, (xyz, indices, kind) => {
      assert.ok(xyz.length > 0 && xyz.length <= 65535 * 3);
      assert.ok(indices.length > 0 && indices.length <= 80000 * 3);
      materials.add(kind);
      if (kind === 1) caves.push({ xyz, indices });
      count += indices.length / 3;
      const grid = Int32Array.from(xyz, (x) => Math.round(x * 50));
      for (let i = 0; i < xyz.length; i += 3) {
        const x = Math.floor(entry(grid, i) / 800) * 16;
        const z = Math.floor(entry(grid, i + 2) / 800) * 16;
        cells.add(x + '/' + z);
        low = Math.min(low, entry(xyz, i + 1));
        high = Math.max(high, entry(xyz, i + 1));
      }
      const visible = new Uint16Array(indices.length);
      const limit = compactOverview({ xyz, indices }, visible, 2.15);
      let kept = 0;
      const seen = new Set<number>();
      for (let i = 0; i < indices.length; i += 3) {
        const a = entry(indices, i),
          b = entry(indices, i + 1),
          c = entry(indices, i + 2);
        const y = Math.min(entry(grid, a * 3 + 1), entry(grid, b * 3 + 1), entry(grid, c * 3 + 1));
        // ATX1 uses 2 cm steps. A cut at 2.15 m lies between ticks 107 and 108.
        if (y <= 107) {
          if (visible[kept] !== a || visible[kept + 1] !== b || visible[kept + 2] !== c)
            assert.fail('Visible face changed');
          kept += 3;
        }
        const min = Math.min(a, b, c),
          max = Math.max(a, b, c);
        const key = (min * 65536 + a + b + c - min - max) * 65536 + max;
        if (seen.has(key)) assert.fail('Repeated triangle');
        seen.add(key);
        const dx = entry(grid, b * 3) - entry(grid, a * 3);
        const dy = entry(grid, b * 3 + 1) - entry(grid, a * 3 + 1);
        const dz = entry(grid, b * 3 + 2) - entry(grid, a * 3 + 2);
        const ex = entry(grid, c * 3) - entry(grid, a * 3);
        const ey = entry(grid, c * 3 + 1) - entry(grid, a * 3 + 1);
        const ez = entry(grid, c * 3 + 2) - entry(grid, a * 3 + 2);
        if (dx * ey === dy * ex && dy * ez === dz * ey && dx * ez === dz * ex) assert.fail('Zero area triangle');
        if (kind === 0 && Math.max(Math.abs(dy), Math.abs(ey), Math.abs(ey - dy)) > 100) walls++;
        if (kind === 2 && !dy && !ey) floors++;
      }
      assert.equal(limit, kept);
    });
    assert.ok(count <= 400000 && walls > 5000 && floors > 5000);
    assert.deepEqual(materials, new Set([0, 1, 2, 3, 4, 5, 6, 11]));
    assert.ok(low < -10 && low > -100 && high > 5 && high < 100);
    // Coarse rock can cross a cell corner with all its vertices in the
    // neighbouring cells. Require a non-degenerate projection within the
    // missing cell, not just matching bounding boxes or touching its edge.
    const coversCell = (x: number, z: number) =>
      caves.some(({ xyz, indices }) => {
        for (let i = 0; i < indices.length; i += 3) {
          const a = entry(indices, i) * 3;
          const b = entry(indices, i + 1) * 3;
          const c = entry(indices, i + 2) * 3;
          const ax = entry(xyz, a),
            az = entry(xyz, a + 2);
          const bx = entry(xyz, b),
            bz = entry(xyz, b + 2);
          const cx = entry(xyz, c),
            cz = entry(xyz, c + 2);
          if (
            Math.min(ax, bx, cx) >= x + 16 ||
            Math.max(ax, bx, cx) <= x ||
            Math.min(az, bz, cz) >= z + 16 ||
            Math.max(az, bz, cz) <= z
          )
            continue;
          if ((bx - ax) * (cz - az) === (cx - ax) * (bz - az)) continue;
          // Parallel projection on the three edge normals completes the
          // separating-axis test after the X/Z intervals above.
          const overlap = (u: number, v: number) => {
            const p = ax * u + az * v,
              q = bx * u + bz * v,
              r = cx * u + cz * v;
            const mid = (x + 8) * u + (z + 8) * v;
            const radius = 8 * (Math.abs(u) + Math.abs(v));
            return Math.min(p, q, r) < mid + radius && Math.max(p, q, r) > mid - radius;
          };
          if (overlap(bz - az, ax - bx) && overlap(cz - bz, bx - cx) && overlap(az - cz, cx - ax)) return true;
        }
        return false;
      });
    // Empty cells in the Deep Forge contain only isolated items hundreds of
    // kilometres below the world. Verify their actual coordinates on disk.
    for (const [id, x, z] of tiles) {
      if (cells.has(x + '/' + z) || coversCell(x, z)) continue;
      const source = unpack(readFileSync(new URL('world/' + id + '.bin', root)));
      worldRoom(
        source,
        tier,
        (xyz) => {
          for (let i = 1; i < xyz.length; i += 3) assert.ok(entry(xyz, i) < -655, 'Missing scenery in ' + id);
        },
        contacts[id],
      );
    }
  });
}

test('failed or late wall cuts cannot leave a floating lid in the distant view', async () => {
  function surface(y: number, kind: number) {
    const xyz = new Float32Array([0, y, 0, 0, y, 1, 1, y, 0]);
    const indices = new Uint16Array([0, 1, 2]);
    return { xyz, indices, kind, spatial: buildIndex(xyz, indices) };
  }
  const camera = new T.PerspectiveCamera(68, 1, 0.25, 1600);
  const ray = {
    ray: { origin: new T.Vector3(0.25, 10, 0.25), direction: new T.Vector3(0, -1, 0) },
    near: 0,
    far: 1600,
    intersectObject: () => [],
  };
  const stop = new AbortController();
  const calls: number[] = [];
  let updates = 0;
  const layer = overview(
    [surface(0, 2), surface(-1, 0)],
    {
      section: async (walls, cut) => {
        assert.deepEqual(
          walls.map((w) => w.id),
          [-2],
        );
        calls.push(cut);
        if (cut === 3) throw Error('failed cut');
        return [surface(cut, 7)];
      },
    },
    stop.signal,
    () => updates++,
  );
  const draw = (cut: number) => layer.render({ render: () => {} }, camera, cut);
  const height = () => layer.pick(ray)?.point.y;
  const finish = () => new Promise<void>((resolve) => setImmediate(resolve));
  draw(2);
  await finish();
  assert.equal(height(), 2);
  draw(3);
  await finish();
  draw(3);
  assert.equal(height(), 0);
  draw(4);
  draw(5);
  await finish();
  assert.equal(height(), 0);
  draw(5);
  await finish();
  assert.equal(height(), 5);
  draw(6);
  stop.abort();
  layer.dispose();
  await finish();
  assert.equal(updates, 4);
  assert.deepEqual(calls, [2, 3, 4, 5, 6]);
});

test('height cuts retain crossing faces, keep patches intact and restore picking on ascent', () => {
  const xyz = new Float32Array([0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 1, 0, 0, 3, 1, 1, 3, 0, 0, 2, 0, 0, 2, 1, 1, 2, 0]);
  const indices = new Uint16Array([6, 7, 8, 0, 1, 2, 3, 4, 5]);
  const patch = new Uint16Array([6, 7, 8, 0, 1, 2]);
  const part = (faces: Uint16Array) => ({ xyz, indices: faces, kind: 2, spatial: buildIndex(xyz, faces) });
  const stop = new AbortController();
  const layer = overview([part(indices), part(patch)], { section: async () => [] }, stop.signal, () => {});
  const camera = new T.PerspectiveCamera(68, 1, 0.25, 1600);
  let version = 0;
  const draw = (height: number, count: number) => {
    layer.render(
      {
        render(scene) {
          const mesh = entry(scene.children, 0);
          const extra = entry(scene.children, 1);
          assert.ok(mesh instanceof T.Mesh && extra instanceof T.Mesh);
          assert.equal(mesh.geometry.drawRange.count, count);
          assert.equal(extra.geometry.drawRange.count, count === 9 ? 6 : Math.min(count, 3));
          assert.deepEqual(indices, new Uint16Array([6, 7, 8, 0, 1, 2, 3, 4, 5]));
          assert.deepEqual(patch, new Uint16Array([6, 7, 8, 0, 1, 2]));
          const attribute: unknown = mesh.geometry.index;
          assert.ok(attribute instanceof T.BufferAttribute);
          version = attribute.version;
          assert.deepEqual(attribute.array.subarray(0, count), count === 9 ? indices : indices.subarray(3, 3 + count));
        },
      },
      camera,
      height,
    );
  };
  const ray = {
    ray: { origin: new T.Vector3(0.125, 10, 0.125), direction: new T.Vector3(0, -1, 0) },
    near: 0,
    far: 100,
    intersectObject: () => [],
  };
  draw(-1, 0);
  assert.equal(layer.pick(ray), undefined);
  draw(0, 3);
  assert.equal(layer.pick(ray)?.point.y, 0);
  draw(1, 6);
  draw(1.5, 6);
  const first = version;
  draw(1.5, 6);
  assert.equal(version, first);
  assert.equal(layer.pick(ray)?.point.y, 1.5);
  draw(1.99995, 9);
  draw(2, 9);
  assert.equal(layer.pick(ray)?.point.y, 2);
  draw(0, 3);
  draw(70, 9);
  stop.abort();
  layer.dispose();
});

test('temporary high flight picks the visible survey and excludes furniture', () => {
  // These three faces overlap at different heights. The last is a prop.
  const xyz = [-2, 1, 3].flatMap((y) => [0, 0, y, 0, 1, y, 1, 0, y]);
  const faces = [0, 1, 2, 0, 3, 4, 5, 3, 6, 7, 8, 10];
  const terrain = { xyz, faces, floorCount: 9, wallStart: 4, propStart: 8 };
  const layer = surveyOverview(terrain, new AbortController().signal, () => assert.fail('Unexpected worker section'));
  const camera = new T.PerspectiveCamera(68, 1, 0.25, 1600);
  const ray = {
    ray: { origin: new T.Vector3(0.25, 10, 0.25), direction: new T.Vector3(0, -1, 0) },
    near: 0,
    far: 1600,
    intersectObject: () => [],
  };
  function target(cut: number) {
    layer.render({ render() {} }, camera, cut);
    return layer.pick(ray)?.point.y;
  }
  assert.equal(target(70), 1);
  assert.equal(target(0), -2);
  assert.equal(target(-3), undefined);
  assert.equal(target(70), 1);
  layer.dispose();
});
