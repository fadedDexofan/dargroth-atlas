import { test } from 'vitest';
import assert from 'node:assert/strict';
import { entry } from '#atlas/entry';
import { containers, furniture, geometry, pointTiers, survey } from '#tests/geometry-fixture';
import { chamber, containerBatches, floorPositions, remainingFurniture } from '#atlas/containers';

const poi = pointTiers();

for (const [index, points] of poi.entries()) {
  const tier = index + 1;
  test('container placement and triangle selection on tier ' + tier, () => {
    const rows = containers(tier);
    const eligible = points.filter((p) => p[0] === 7 && !p[5] && p[6]);
    assert.deepEqual(
      rows.map((r) => r[0]),
      eligible.map((p) => p[9]),
    );
    const selectable = new Set<number>();
    for (const [i, row] of rows.entries()) {
      const [id, style, m, parts] = row;
      const [, x, z, y] = entry(eligible, i);
      for (const [j, value] of [x, y, z].entries()) {
        assert.ok(Math.abs(entry(m, 4 * j + 3) / 1000 - value) <= 0.016);
      }
      const frame = chamber(row);
      if (style === 'mounted') {
        assert.equal(frame, null);
        continue;
      }

      assert.ok(frame);
      assert.ok(parts.length && parts.every((p) => p.slice(3).every((size) => size > 0)));
      assert.ok([frame.x, frame.y, frame.z, frame.yaw, frame.range, frame.top].every(Number.isFinite));
      assert.equal(frame.id, id);
      selectable.add(id);
    }

    const rendered = new Set<number>();
    for (const batch of containerBatches(rows)) {
      assert.ok(batch.xyz.every(Number.isFinite));
      assert.equal(batch.indices.length, 3 * batch.owners.length);
      assert.ok(batch.indices.every((i) => Number.isInteger(i) && i >= 0 && i < batch.xyz.length / 3));
      for (const owner of batch.owners) rendered.add(owner);
    }

    assert.deepEqual(rendered, selectable);
    const proxies = remainingFurniture(furniture(tier), rows);
    const placements = new Set(rows.filter((r) => r[1] === 'chest').map((r) => r[2].join()));
    for (const [shape, ...matrix] of proxies.instances) {
      assert.ok(shape !== undefined);
      if (entry(proxies.shapes, shape)[0] === 'chest') assert.ok(!placements.has(matrix.join()));
    }
  });
}

test('the metal straps on chest 181008 stand proud of the wooden lid', () => {
  const chest = containers(1).find(([id]) => id === 181008);
  assert.ok(chest);
  const parts = [...containerBatches([chest])];

  function peak(material: number) {
    const batch = parts.find((part) => part.material === material);
    assert.ok(batch);
    const { xyz } = batch;

    return Math.max(...xyz.filter((_, i) => i % 3 === 1));
  }

  assert.ok(peak(10) > peak(9) + 0.002, 'metal and wood overlap at the crown');
});

test('chest 205877 sits on the rendered floor without changing navigation or a second storey', async () => {
  const { terrain } = await import('#atlas/surface');
  const geo = geometry(1);
  const model = terrain(geo.data, geo.terrainMask, survey(1));
  const rows = containers(1);
  const original = model.xyz.slice();
  const positions = floorPositions(model, rows);
  let hits = 0;
  for (let i = 0; i < model.floorCount; i += 3) {
    if (
      Math.abs(entry(model.xyz, i) - 172.3) < 0.001 &&
      Math.abs(entry(model.xyz, i + 1) - 202.3) < 0.001 &&
      Math.abs(entry(model.xyz, i + 2) - 0.35) < 0.001
    ) {
      hits++;
      const height = entry(positions, i + 1);
      assert.ok(height <= 0 && height > -0.01);
    }
  }

  assert.ok(hits);
  assert.deepEqual(model.xyz, original);
  const sample = { xyz: [172.3, 202.3, 3.35, 171.89, 203.2, 0.35, 172.3, 202.3, -0.3], floorCount: 9 };
  assert.deepEqual(floorPositions(sample, rows), floorPositions(sample, []));
});

test('invalid floor buffers and missing furniture shapes fail before rendering', () => {
  assert.throws(() => floorPositions({ floorCount: 2, xyz: [1, 2] }, []), RangeError);
  assert.throws(() => floorPositions({ floorCount: 3, xyz: [1, 2] }, []), RangeError);
  assert.throws(() => floorPositions({ floorCount: 3, xyz: { length: 3 } }, []), RangeError);
  assert.throws(() => remainingFurniture({ shapes: [], instances: [[0]] }, []), RangeError);
});
