import assert from 'node:assert/strict';
import { test } from 'vitest';
import { entry } from '#atlas/entry';
import { raster, schematic, terrain } from '#atlas/surface';
import {
  containers,
  rasterContext,
  geometry,
  survey as readSurvey,
  data as loadData,
  numbers,
} from '#tests/geometry-fixture';

const survey = { slopes: {}, clip: {}, tiles: [], deck: [], walls: [], caps: [], stairs: [] };
const ctx = rasterContext(20, 20);

for (const [tier, id, shelf] of [
  [1, 337590, 1.25],
  [1, 340957, 1.25],
  [1, 340965, 0.75],
  [2, 460566, 1.25],
  [3, 476165, 0.75],
  [4, 360164, 1.25],
  [4, 448274, 1.25],
  [4, 562300, 1.25],
] as const) {
  test('tier ' + tier + ' keeps the wall shelf under jewellery box ' + id, () => {
    const row = containers(tier).find(([key]) => key === id);
    assert.ok(row);
    const model = schematic([], [], survey, [], [row], []);
    const [key, first, last] = entry(model.sections, 0);
    assert.equal(key, id);
    assert.equal(model.frames.size, 1);
    assert.equal(last - first, row[3].length * 160);
    assert.equal(model.floorCount, 0);

    // Render the scenery alone at the box pivot. A shelf on the opposite
    // side of the same wall has the right height but cannot carry this box.
    const scenery = { ...model, sections: [], faces: model.faces.subarray(0, first) };
    const ox = row[2][3] / 1000;
    const oy = row[2][11] / 1000;
    const hit = raster(
      ctx,
      scenery,
      { X: 10, Y: 10, cos: 1, sin: 0, tilt: 1, rise: 0, stretch: 1, scale: 80, ox, oy },
      Infinity,
      true,
    )(10, 10);
    assert.ok(hit, 'missing shelf');
    assert.ok(Math.abs(hit[2] - shelf) < 0.001);
    const start = entry(model.faces, first) * 3;
    const bottom = Math.min(...model.diagram.subarray(start).filter((_, i) => i % 3 === 2));
    assert.ok(Math.abs(bottom - hit[2]) < 0.01);
  });
}

test('a different backing at the same offset cannot inherit a plate cut', () => {
  const edge = readSurvey(2).backingEdges?.find(({ fill }) => fill.length);
  assert.ok(edge);
  const uncut = { ...survey, fallenDeck: [0, 0, 0, 1000, 0, 0, 0, 1000, 0] };
  const revised = edge.source.slice();
  revised[5] = entry(revised, 5) + 1;
  const expected = schematic([], [], uncut, [], [], revised);
  const actual = schematic([], [], { ...uncut, backingEdges: [{ ...edge, offset: 0 }] }, [], [], revised);
  assert.deepEqual(actual.diagram, expected.diagram);
  assert.deepEqual(actual.faces, expected.faces);
});

test('the broken barracks in tier II carry seven chests without changing the walk mesh', () => {
  const { data, terrainMask } = geometry(2);
  const section = readSurvey(2);
  const rows = containers(2);
  const backing = loadData('backing-2');
  assert.ok(numbers(backing));
  const model = schematic(data, terrainMask, section, [], rows, backing);
  const raw = terrain(data, terrainMask, section);
  assert.equal(raw.floorCount, model.floorCount);
  assert.deepEqual(model.xyz.subarray(0, model.floorCount), raw.xyz.subarray(0, raw.floorCount));
  // Two backing triangles at the damaged eastern edge used to rise to
  // the main floor, hiding the measured surface by more than a metre.
  for (const [ox, oy, height] of [
    [210, 84.24, -1.6934],
    [210.01, 84.11, -1.7158],
  ] as const) {
    const corner = raster(
      ctx,
      model,
      { X: 10, Y: 10, cos: 1, sin: 0, tilt: 1, rise: 0, stretch: 1, scale: 144, ox, oy },
      Infinity,
      false,
      false,
    )(10, 10);
    assert.ok(corner && Math.abs(corner[2] - height) < 0.01, 'wrong deck edge height: ' + corner?.[2]);
  }
  // The western plate meets both a wall and a bronze grille.
  // Check exposed stone and the protected side of the joint separately.
  for (const [ox, oy, height] of [
    [199.2625, 89.0875, -0.6758],
    [198.7, 89.35, -0.22901],
    [199.02, 89.25, -0.35525],
  ] as const) {
    const corner = raster(
      ctx,
      model,
      { X: 10, Y: 10, cos: 1, sin: 0, tilt: 1, rise: 0, stretch: 1, scale: 144, ox, oy },
      Infinity,
      false,
      false,
    )(10, 10);
    assert.ok(corner && Math.abs(corner[2] - height) < 0.001, 'wrong western support: ' + corner?.[2]);
  }
  // Upper faces sampled in ATW1. The last chest rests on its own
  // detached fragment, pitched more steeply than the room as a whole.
  for (const [id, height] of [
    [269625, -1.865],
    [269636, -0.642],
    [269642, -0.392],
    [269646, -2.418],
    [269647, -1.141],
    [269656, -1.52],
    [269649, -3.032],
  ] as const) {
    const row = rows.find(([key]) => key === id);
    assert.ok(row);
    const view = {
      X: 10,
      Y: 10,
      cos: 1,
      sin: 0,
      tilt: 1,
      rise: 0,
      stretch: 1,
      scale: 80,
      ox: row[2][3] / 1000,
      oy: row[2][11] / 1000,
    };
    const bare = raster(ctx, model, view, Infinity, false, false)(10, 10);
    assert.ok(bare && Math.abs(bare[2] - height) < 0.01, 'wrong support beneath ' + id + ': ' + bare?.[2]);
    const pick = raster(ctx, model, view, Infinity, true, true);
    assert.equal(pick.container(10, 10), id);
  }
});

for (const [tier, id] of [
  [1, 340965],
  [3, 476165],
] as const) {
  test('the lower shelf is open in front of the wall for box ' + id, () => {
    const row = containers(tier).find(([key]) => key === id);
    assert.ok(row);
    const { walls, caps } = readSurvey(tier);
    const model = schematic([], [], { ...survey, walls, caps }, [], [row], []);
    const view = {
      X: 10,
      Y: 10,
      cos: 1,
      sin: 0,
      tilt: 1,
      rise: 0,
      stretch: 1,
      scale: 80,
      ox: row[2][3] / 1000,
      oy: row[2][11] / 1000,
    };
    const pick = raster(ctx, model, view, Infinity, true, true);
    assert.equal(pick.container(10, 10), id);
    const changed = [];
    for (let i = 0; i < model.diagram.length; i += 3) {
      if (model.diagram[i + 2] === model.xyz[i + 2]) continue;
      changed.push([
        Math.round(entry(model.diagram, i) * 100),
        Math.round(entry(model.diagram, i + 1) * 100),
        entry(model.diagram, i + 2),
      ]);
    }
    // Keep the back, uprights, adjoining shelves and original scene intact.
    const corners =
      tier === 1
        ? [
            [15582, 24222],
            [15918, 24222],
            [15918, 24238],
            [15582, 24238],
          ]
        : [
            [6336, 10776],
            [6206, 11086],
            [6192, 11080],
            [6322, 10768],
          ];
    assert.deepEqual(
      changed,
      corners.map(([x, z]) => [x, z, 0.75]),
    );
    const back = raster(ctx, model, view, Infinity, true, false)(10, 10);
    assert.ok(back && Math.abs(back[2] - 0.75) < 0.001);
  });
}
