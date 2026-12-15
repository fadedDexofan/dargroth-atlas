import assert from 'node:assert/strict';
import { test } from 'vitest';
import type { Container } from '#atlas/containers';
import { entry } from '#atlas/entry';
import { containers, rasterContext, geometry, places, survey as readSurvey } from '#tests/geometry-fixture';
import * as surface from '#atlas/surface';
import * as pins from '#atlas/interiors';
import * as camera from '#atlas/spectator';

const survey: surface.Survey = { slopes: {}, clip: {}, tiles: [], deck: [], walls: [], caps: [], stairs: [] };
const box: Container = [42, 'chest', [1000, 0, 0, 0, 0, 1000, 0, 0, 0, 0, 1000, 0], [[0, 300, 0, 600, 600, 1200]]];
const view = { X: 50, Y: 50, cos: 1, sin: 0, tilt: 1, rise: 0, stretch: 1, scale: 50, ox: 0, oy: 0 };
const ctx = rasterContext(100, 100);

function height(pick: ReturnType<typeof surface.raster>, x: number, y: number) {
  const point = pick(x, y);
  assert.ok(point);
  return point[2];
}

test('schematic keeps navigation intact and only adds surveyed support to the visual floor', () => {
  const floor = [[11, 1, 0, 0, 100, 0, 0, 100]];
  const actual = surface.schematic(
    floor,
    [0],
    survey,
    [['crate', 0, 0, 100, 100, 100, 100, 0, 99]],
    [],
    [-100, 0, 0, 0, 0, 100],
  );
  assert.deepEqual(actual.xyz.slice(0, actual.floorCount), surface.terrain(floor, [0], survey).xyz);
  assert.equal(actual.faces.length, actual.propStart);
  const pick = surface.raster(ctx, actual, view, 10, true);
  assert.ok(Math.abs(height(pick, 60, 60)) < 0.01);
  assert.ok(pick(40, 60));
  assert.equal(pick(40, 40), null);
});

test('chest surface, lid, empty corners, hidden furniture and a higher floor have distinct hits', () => {
  const scene = surface.schematic([], [], survey, [], [box], []);
  const pick = surface.raster(ctx, scene, view, 10, true);
  assert.equal(pick.container(50, 50), 42);
  assert.equal(pick.container(56, 70), 42);
  assert.equal(pick.container(69, 70), null);
  assert.ok(height(pick, 50, 50) > height(pick, 64, 50));
  assert.equal(surface.raster(ctx, scene, view, 10, true, false).container(50, 50), null);
  const covered = surface.schematic([[200, 1, -100, -100, 100, -100, 0, 100]], [0], survey, [], [box], []);
  assert.equal(surface.raster(ctx, covered, view, 10, true).container(50, 50), null);
  assert.equal(surface.raster(ctx, covered, view, 1, true).container(50, 50), 42);
});

test('all four diagrams use the exported container sections without decorative stacks', () => {
  for (let n = 1; n <= 4; n++) {
    const rows = containers(n);
    const scene = surface.schematic([], [], survey, [], rows, []);
    assert.deepEqual(
      [...scene.frames.keys()],
      rows.filter((row) => row[3].length).map((row) => row[0]),
    );
    assert.ok(scene.xyz.every(Number.isFinite));
    assert.ok(scene.faces.every((x, i) => (i % 4 === 3 ? x <= 16 : x < scene.xyz.length / 3)));
  }
});

test('projected chest pins sit on their anchors unless blocked and route badges stay readable', () => {
  const [pin] = pins.layoutScene([[7, 100, 100, 0]], (x, y) => [x, y], 300, 200, [], 30, []);
  assert.ok(pin);
  assert.deepEqual([pin.u, pin.v], [100, 100]);
  const [shifted] = pins.layoutScene([[7, 100, 100, 0]], (x, y) => [x, y], 300, 200, [[100, 100]], 30, []);
  assert.ok(shifted);
  assert.ok(Math.hypot(shifted.u - 100, shifted.v - 100) >= 30);
  assert.equal(shifted.connector, false);
});

test('relief hits prefer the closest visible icon, then its leader, without stealing empty terrain', () => {
  const a = { x: 80, y: 40, anchor: [80, 110] satisfies [number, number] },
    b = { x: 110, y: 40 };
  assert.equal(pins.reliefHit([a, b], 94, 40), a);
  assert.equal(pins.reliefHit([a, b], 96, 40), b);
  assert.equal(pins.reliefHit([a, b], 80, 85), a);
  assert.equal(pins.reliefHit([a, b], 102, 85), undefined);
});

test('orbit camera automatic loot depends on projected metres, including in portrait', () => {
  assert.ok(camera.sceneScale(620, 50) > 6);
  assert.ok(camera.sceneScale(620, 500) < 6);
  assert.ok(camera.sceneScale(1240, 100) === camera.sceneScale(620, 50));
});

test('reopening reuses only static geometry, with independent picking and fresh spoiler settings', () => {
  const open = surface.createSchematicCache();
  const sources: [number[][], number[], surface.Survey, surface.Prop[]] = [[], [], survey, []];
  const boxes = [box];
  const base: number[] = [];
  const first = open(...sources, boxes, base);
  const pick = surface.raster(ctx, first, view, 10, true);
  const second = open(...sources, boxes, base);
  assert.equal(second.diagram, first.diagram);
  assert.equal(second.nearest, first.nearest);
  assert.equal(second.faces, first.faces);
  surface.raster(ctx, second, { ...view, ox: 30 }, 10, true);
  assert.equal(pick.container(50, 50), 42);
  assert.equal(open(...sources, null, base).frames.size, 0);
  const visible = open(...sources, boxes, base);
  assert.equal(visible.frames.size, 1);
  assert.notEqual(first.diagram, visible.diagram);
  assert.notEqual(first.nearest, visible.nearest);
  const support = [-100, 0, 0, 0, 0, 100];
  assert.ok(open(...sources, boxes, support).faces.length > visible.faces.length);
});

test('viewport and height clipping preserve a crossing triangle with no vertices in view', () => {
  const scene = surface.terrain([[100, 1, -400, -400, 400, -400, 0, 400]], [0], survey);
  for (const [ox, oy] of [
    [10, 0],
    [-10, 0],
    [0, 10],
    [0, -10],
  ] as const) {
    assert.equal(surface.raster(ctx, scene, { ...view, ox, oy }, 1, true)(50, 50), null);
  }

  assert.equal(surface.raster(ctx, scene, view, 0.99, true)(50, 50), null);
  const pick = surface.raster(ctx, scene, view, 1, true);
  assert.deepEqual(pick(50, 50), [0, 0, 1]);
  for (const x of [0, 99]) for (const y of [0, 99]) assert.equal(height(pick, x, y), 1);
});

test('every visible pixel of a container edge at the cut can be selected', () => {
  // A sloping face meets the cut along the 14-pixel edge BC. Computing
  // the weight of A as 1 - u - v used to reject taps at y=2,3,6 and 12.
  const camera = { ...view, X: 0, Y: 0, scale: 1 };
  for (const height of [-1, 1]) {
    for (const [a, b, c] of [
      [0, 1, 2],
      [1, 2, 0],
      [2, 0, 1],
      [0, 2, 1],
      [1, 0, 2],
      [2, 1, 0],
    ] as const) {
      const scene: surface.Surface = {
        ...surface.terrain([], [], survey),
        xyz: new Float32Array([0, 0, height, 14, 0, 0, 14, 14, 0]),
        faces: new Uint32Array([a, b, c, 6]),
        sections: [[42, 0, 4]],
      };
      for (const cut of [0, -Number.MIN_VALUE, 0.5]) {
        const pick = surface.raster(ctx, scene, camera, cut, true);
        for (let y = 0; y <= 14; y++) {
          const msg = JSON.stringify({ height, a, b, c, cut, y });
          assert.equal(!!pick(14, y), cut >= 0, msg);
          assert.equal(pick.container(14, y), cut >= 0 ? 42 : null, msg);
        }
      }
    }
  }
});

test('nearest floor height always picks the first equal-distance vertex, including across cells', () => {
  // The first two vertices tie from x=4. The last vertex is scenery.
  const xyz = new Float32Array([5, -1, 3, 3, -1, -7, 5, -1, 8, 4, -1, 77]);
  const height = surface.floorHeightLookup({ xyz, floorCount: 9 });
  for (let i = 0; i < 64; i++) {
    assert.equal(height(4, -1), 3);
    assert.equal(height(5, -1), 3);
    assert.equal(height(-300, 300), -7);
    assert.equal(height(3.99999, -1), -7);
    assert.equal(height(4.00001, -1), 3);
  }
  const empty = surface.floorHeightLookup({ xyz, floorCount: 0 });
  for (let i = 0; i < 48; i++) assert.equal(empty(1, 1), 0);
});

// A full scan is quadratic in the fixture size. Isolate each tier so a
// failed or slow comparison identifies the relevant geometry.
for (const [i, rows] of places().poi.entries()) {
  test(`indexed marker heights match a full floor scan on tier ${i + 1}`, () => {
    const { data, terrainMask } = geometry(i + 1);
    const mesh = surface.terrain(data, terrainMask, readSurvey(i + 1));
    const height = surface.floorHeightLookup(mesh);
    const { xyz, floorCount } = mesh;
    // Validate each vertex once. The reference still scans every vertex in
    // source order for each marker, independently of the spatial index.
    const vertices: [number, number, number][] = [];
    for (let k = 0; k < floorCount; k += 3) vertices.push([entry(xyz, k), entry(xyz, k + 1), entry(xyz, k + 2)]);
    for (const [, x, z] of rows) {
      let best = Infinity,
        expected = 0;
      for (const vertex of vertices) {
        const distance = (vertex[0] - x) ** 2 + (vertex[1] - z) ** 2;
        if (distance < best) {
          best = distance;
          expected = vertex[2];
        }
      }
      assert.equal(height(x, z), expected);
    }
  });
}

test('the software renderer rejects partial vertices, partial faces and bad indices', () => {
  const base = surface.terrain([[0, 1, 0, 0, 100, 0, 0, 100]], [0], survey);
  const draw = (model: surface.Surface) => surface.raster(ctx, model, view, 10, true);
  assert.throws(() => draw({ ...base, xyz: base.xyz.slice(0, -1) }), /Incomplete vertex/);
  assert.throws(() => draw({ ...base, faces: base.faces.slice(0, -1) }), /Incomplete face/);
  assert.throws(() => draw({ ...base, faces: new Uint32Array([0, 1, base.xyz.length / 3, 0]) }), /Invalid face index/);
});
