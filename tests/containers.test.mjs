import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chamber, containerBatches, remainingFurniture } from '../docs/src/containers.js';

const data = (name) => JSON.parse(readFileSync('docs/data/v0.4/' + name + '.json', 'utf8'));
const { poi } = data('places');

for (const [index, points] of poi.entries()) {
  const tier = index + 1;
  test('container placement and triangle selection on tier ' + tier, () => {
    const rows = data('containers-' + tier);
    const eligible = points.filter((p) => p[0] === 7 && !p[5] && p[6]);
    assert.deepEqual(
      rows.map((r) => r[0]),
      eligible.map((p) => p[9]),
    );
    const selectable = new Set();
    for (const [i, row] of rows.entries()) {
      const [id, style, m, parts] = row;
      const [, x, z, y] = eligible[i];
      for (const [j, value] of [x, y, z].entries())
        assert.ok(Math.abs(m[4 * j + 3] / 1000 - value) <= 0.016);
      const frame = chamber(row);
      if (style === 'mounted') {
        assert.equal(frame, null);
        continue;
      }

      assert.ok(parts.length && parts.every((p) => p.slice(3).every((size) => size > 0)));
      assert.ok([frame.x, frame.y, frame.z, frame.yaw, frame.range, frame.top].every(Number.isFinite));
      assert.equal(frame.id, id);
      selectable.add(id);
    }

    const rendered = new Set();
    for (const batch of containerBatches(rows)) {
      assert.ok(batch.xyz.every(Number.isFinite));
      assert.equal(batch.indices.length, 3 * batch.owners.length);
      assert.ok(batch.indices.every((i) => Number.isInteger(i) && i >= 0 && i < batch.xyz.length / 3));
      for (const owner of batch.owners) rendered.add(owner);
    }

    assert.deepEqual(rendered, selectable);
    const proxies = remainingFurniture(data('furniture-' + tier), rows);
    const placements = new Set(rows.filter((r) => r[1] === 'chest').map((r) => r[2].join()));
    for (const [shape, ...matrix] of proxies.instances)
      if (proxies.shapes[shape][0] === 'chest') assert.ok(!placements.has(matrix.join()));
  });
}

test('the metal straps on chest 181008 stand proud of the wooden lid', () => {
  const chest = data('containers-1').find(([id]) => id === 181008);
  const parts = [...containerBatches([chest])];

  function peak(material) {
    const { xyz } = parts.find((part) => part.material === material);

    return Math.max(...xyz.filter((_, i) => i % 3 === 1));
  }

  assert.ok(peak(10) > peak(9) + 0.002, 'metal and wood overlap at the crown');
});

test('chest 205877 sits on the rendered floor without changing navigation or a second storey', async () => {
  const { floorPositions } = await import('../docs/src/containers.js');
  const { terrain } = await import('../docs/src/surface.js');
  const geo = data('geometry-1');
  const model = terrain(geo.data, geo.terrainMask, data('survey-1'));
  const rows = data('containers-1');
  const original = model.xyz.slice();
  const positions = floorPositions(model, rows);
  let hits = 0;
  for (let i = 0; i < model.floorCount; i += 3) {
    if (
      Math.abs(model.xyz[i] - 172.3) < 0.001 &&
      Math.abs(model.xyz[i + 1] - 202.3) < 0.001 &&
      Math.abs(model.xyz[i + 2] - 0.35) < 0.001
    ) {
      hits++;
      assert.ok(positions[i + 1] <= 0 && positions[i + 1] > -0.01);
    }
  }

  assert.ok(hits);
  assert.deepEqual(model.xyz, original);
  const sample = { xyz: [172.3, 202.3, 3.35, 171.89, 203.2, 0.35, 172.3, 202.3, -0.3], floorCount: 9 };
  assert.deepEqual(floorPositions(sample, rows), floorPositions(sample, []));
});
