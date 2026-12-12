import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fitTier, flyDelta, fov, furnitureBatches } from '../docs/src/spectator.js';
import { reliefTile, beyondRooms } from '../docs/src/walk.js';
import { terrain } from '../docs/src/surface.js';

const data = (name) =>
  JSON.parse(readFileSync(new URL('../docs/data/v0.4/' + name + '.json', import.meta.url)));
test('flight follows the view vector with bounded speed even looking straight down', () => {
  for (let i = -12; i <= 12; i++) {
    const pitch = (i * Math.PI) / 24;
    for (const yaw of [0, 0.73, Math.PI, -Math.PI / 2]) {
      const d = flyDelta(yaw, pitch, 0, 1, 0, 7);
      assert.ok(Math.abs(Math.hypot(...d) - 7) < 1e-9);
      assert.ok(Math.abs(d[1] - 7 * Math.sin(pitch)) < 1e-9);
      assert.ok(Math.hypot(...flyDelta(yaw, pitch, 1, 1, -1, 7)) <= 7 + 1e-9);
    }
  }
});
for (const n of [1, 2, 3, 4]) {
  test('tier ' + n + ' fits every navigation vertex on mobile and desktop', () => {
    const src = data('geometry-' + n),
      m = terrain(src.data, src.terrainMask, data('survey-' + n));
    for (const aspect of [320 / 500, 430 / 820, 1920 / 960]) {
      const {
        foot: [cx, , cz],
        zoom,
        pitch,
      } = fitTier(m, aspect);
      assert.ok(zoom > 43 && zoom < 1800);
      const sin = Math.sin(pitch),
        cos = Math.cos(pitch);
      for (let j = 0; j < m.floorCount; j += 3) {
        const x = m.xyz[j] - cx,
          y = m.xyz[j + 2] - 0.7 + zoom * sin,
          z = m.xyz[j + 1] - cz - zoom * cos;
        const size = (y * sin - z * cos) * Math.tan((fov * Math.PI) / 360);
        if (!(Math.abs(x) < size * aspect && Math.abs(y * cos + z * sin) < size))
          assert.fail('clipped vertex ' + j / 3);
      }
    }
  });
  test('tier ' + n + ' has unique placements, valid faces and nonempty prop families', () => {
    const layer = data('furniture-' + n);
    const types = new Set(layer.shapes.map((s) => s[0]));
    for (const kind of ['table', 'bed', 'cabinet', 'seat', 'chest', 'bucket', 'book'])
      assert.ok(types.has(kind));
    assert.equal(new Set(layer.instances.map((row) => row.join())).size, layer.instances.length);
    for (const { xyz, indices } of furnitureBatches(layer)) {
      assert.ok(xyz.length && xyz.every(Number.isFinite));
      assert.ok(indices.length % 3 === 0 && indices.every((i) => i >= 0 && i < xyz.length / 3));
    }
  });
}
test('camp cupboard bodies retain their roll and fifteen parts beside the detached doors', () => {
  const { shapes, instances } = data('furniture-1');
  for (const [x, z] of [
    [111838, 229405],
    [111952, 227828],
  ]) {
    const row = instances.find((v) => v[4] === x && v[12] === z);
    assert.ok(row);
    assert.equal(shapes[row[0]][0], 'cabinet');
    assert.equal(shapes[row[0]][1].length, 15);
    assert.ok(Math.abs(row[6]) < 100);
    const [{ xyz }] = furnitureBatches({ shapes, instances: [row] });
    assert.equal(xyz.length, 15 * 8 * 3);
    const heights = xyz.filter((_, i) => i % 3 === 1);
    assert.ok(Math.min(...heights) < 0.18 && Math.max(...heights) > 0.7);
  }
});

test('outer rooms on tier four have survey walls and floors past the stream cutoff', () => {
  const g = data('geometry-4');
  const t = terrain(g.data, g.terrainMask, data('survey-4'));
  const outside = reliefTile(t, 128, 320, true);
  assert.ok(outside.get(0).length > 90);
  assert.ok(outside.get(2).length > 90);
  for (const v of outside.values())
    for (let i = 0; i < v.length; i += 9) {
      assert.ok(
        beyondRooms((v[i] + v[i + 3] + v[i + 6]) / 3, (v[i + 2] + v[i + 5] + v[i + 8]) / 3),
      );
    }
  assert.equal(reliefTile(t, 128, 128, true).size, 0);
});
