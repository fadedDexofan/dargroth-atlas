import assert from 'node:assert/strict';
import { test } from 'vitest';
import { entry } from '#atlas/entry';
import { raster, schematic } from '#atlas/surface';
import { containers, rasterContext, survey } from '#tests/geometry-fixture';

const empty = { clip: {}, slopes: {}, walls: [], stairs: [], tiles: [], caps: [], deck: [] };

test('an open shaft shows its sides at an angle, with no cap, floor or 3D proxy', () => {
  const diagram = schematic(
    [],
    [],
    { ...empty, shafts: [[-800, -100, -100, 100, -100, 100, 100, -100, 100]] },
    [],
    [],
    [],
  );
  const ctx = rasterContext(100, 100);
  const view = { X: 50, Y: 50, ox: 0, oy: 0, cos: 1, sin: 0, tilt: 0.6, rise: 0.8, stretch: 1, scale: 20 };
  const hit = raster(ctx, diagram, view, 10, true, false)(50, 50);
  assert.ok(hit && Math.abs(hit[1] + 1) < 0.05 && Math.abs(hit[2] + 3 / 4) < 0.05);
  assert.equal(raster(ctx, diagram, { ...view, tilt: 1, rise: 0 }, 10, true)(50, 50), null);
  assert.equal(raster(ctx, diagram, view, 10, false)(50, 50), null);
  assert.equal(diagram.floorCount, 0);
  assert.equal(diagram.scene.faces.length, 0);
});

test('both tier I rope shafts follow the survey perimeter and show only a short lip below floor level', () => {
  const shafts = survey(1).shafts;
  assert.ok(shafts);
  assert.deepEqual(
    shafts.map((ring) => ring[0]),
    [-1200, -800],
  );
  const diagram = schematic([], [], { ...empty, shafts }, [], [], []);
  assert.equal(
    diagram.faces.length,
    shafts.reduce((n, ring) => n + (ring.length - 1) * 4, 0),
  );
  let i = 0;
  for (const [depth, ...ring] of shafts) {
    assert.ok(depth !== undefined && ring.length >= 6 && ring.length % 2 === 0);
    for (let j = 0; j < ring.length; j += 2) {
      for (const height of [0, -110]) {
        for (const value of [entry(ring, j), entry(ring, j + 1), height]) {
          assert.equal(diagram.diagram[i++], Math.fround(value / 100));
        }
      }
    }
  }
});

test('schematic walls preserve the 3D container ranges and shift the same faces in relief', () => {
  const row = entry(containers(1), 0);
  const section = survey(1);
  const relief = schematic(
    [],
    [],
    { ...empty, shafts: section.shafts ?? [], outcrops: section.outcrops ?? { rings: [], caps: [] } },
    [],
    [row],
    [],
  );
  const { scene } = relief;
  assert.ok(relief.propStart > 0 && scene.propStart === 0);
  assert.deepEqual(scene.sections, [[row[0], 0, scene.faces.length]]);
  assert.deepEqual(relief.sections, [[row[0], relief.propStart, relief.faces.length]]);
  assert.deepEqual(relief.faces.subarray(relief.propStart), scene.faces);
});
