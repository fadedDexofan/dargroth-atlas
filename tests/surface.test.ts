import { createHash } from 'node:crypto';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { entry } from '#atlas/entry';
import {
  containers,
  geometry,
  interiors as loadInteriors,
  pointTiers,
  rasterContext,
  survey as loadSurvey,
} from '#tests/geometry-fixture';
import collections from '../web/data/v0.4/collections.json' with { type: 'json' };
import type { Surface } from '#atlas/surface';
import { terrain, raster, schematic } from '#atlas/surface';

import { layoutPoints } from '#atlas/interiors';

const poi = pointTiers();
const interiors = loadInteriors();
const archive = new Set(collections.archiveRows.map(([key]) => key));

for (let n = 1; n <= 4; n++) {
  test('tier ' + n + ' has registered scene data, valid surfaces and journal links', () => {
    const geo = geometry(n),
      survey = loadSurvey(n);
    for (const [i, heights] of Object.entries(survey.slopes)) {
      const [average, , ...xy] = entry(geo.data, Number(i));
      assert.ok(average !== undefined);
      assert.equal(xy.length, 2 * heights.length);
      assert.ok(Math.abs(average - heights.reduce((a, b) => a + b, 0) / heights.length) <= 1);
    }

    for (const [rings, indices] of [
      [survey.tiles, survey.deck],
      [survey.walls, survey.caps],
    ] as const) {
      const count = rings.flat().length / 2;
      assert.ok(count > 0 && indices.length > 0 && indices.length % 3 === 0);
      assert.ok(indices.every((k) => Number.isInteger(k) && k >= 0 && k < count));
    }

    const tier = entry(poi, n - 1);
    for (const row of tier.filter((r) => r[7] === 'Note')) {
      const note = survey.notes[row[9]];
      assert.ok(note && archive.has(note));
    }

    const { props, items } = entry(interiors, n - 1);
    const existing = new Set(tier.map((row) => row[9]));
    assert.ok(items.length > 0 && props.length > 0);
    for (const row of items) {
      assert.equal(row[0], 15);
      assert.deepEqual(row.slice(5, 7), [0, 1]);
      assert.ok(row.slice(1, 4).every(Number.isFinite));
      assert.ok(!existing.has(row[9]));
      existing.add(row[9]);
    }

    assert.ok(props.every((row) => row.length === 9 && row.slice(4, 7).every((x) => typeof x === 'number' && x > 0)));
    const { xyz, faces, propStart } = terrain(geo.data, geo.terrainMask, survey, props);
    assert.ok(faces.length > propStart);
    assert.ok(xyz.every(Number.isFinite));
    assert.ok(faces.every((x, i) => (i % 4 === 3 ? x <= (i < propStart ? 4 : 16) : x < xyz.length / 3)));
  });
}

test('surface picking interpolates slopes, resolves overlapping floors and clips at Y', () => {
  const ctx = rasterContext(80, 80);
  const model = terrain(
    [
      [0, 1, 0, 0, 500, 0, 0, 500],
      [-200, 1, 0, 0, 500, 0, 0, 500],
    ],
    [1, 0],
    { slopes: { 0: [0, 500, 0] }, clip: {}, tiles: [], deck: [], walls: [], caps: [], stairs: [] },
  );
  const view = {
    X: 0,
    Y: 0,
    scale: 10,
    cos: 1,
    sin: 0,
    tilt: 1,
    rise: 0,
    stretch: 2,
    ox: 0,
    oy: 0,
  };
  const pick = raster(ctx, model, view, 2, true);
  assert.deepEqual(pick(10, 10), [1, 1, 1]);
  assert.deepEqual(pick(30, 10), [3, 1, -2]);
  assert.equal(pick(70, 70), null);
  assert.equal(pick(90, 0), null);
  assert.equal(raster(ctx, model, view, -3, false)(10, 10), null);
});

test('nearby markers remain selectable and leave room for the route and controls', () => {
  const rows: [number, number, number, number][] = [
    [7, 60, 60, 0],
    [15, 61, 61, 0],
    [7, 150, 68, 0],
    [7, 180, 178, 0],
  ];
  const project = (x: number, y: number): [number, number] => [x, y];
  const blocked = (x: number, y: number) => x >= 160 && y >= 140;
  const bins = layoutPoints(rows, project, 220, 220, [[60, 31]], 18, [[160, Infinity, 140, Infinity]]);
  assert.equal(bins.length, 3);
  assert.deepEqual(
    bins.flatMap((b) => b.rows),
    rows,
  );
  for (const { u, v, x, y } of bins) {
    assert.ok(Math.hypot(u - 60, v - 31) >= 30);
    assert.ok(!blocked(u, v));
    assert.ok(Math.hypot(u - x, v - y) > 12);
  }
});

test('diagonal scanlines keep both windings, clipped edges and picking at preview density', () => {
  const ctx = rasterContext(128, 96);
  const xyz = new Float32Array([-20, -10, -2, 150, 80, 2, 150, 90, 2]);
  for (const order of [
    [0, 1, 2],
    [2, 1, 0],
  ]) {
    const model: Surface = {
      xyz,
      faces: new Uint32Array([...order, 0]),
      floorCount: xyz.length,
      wallStart: 4,
      propStart: 4,
      propVertex: xyz.length / 3,
      sections: [],
      frames: new Map(),
    };
    for (const scale of [1, 0.5, 1]) {
      const pick = raster(
        ctx,
        model,
        {
          X: 0,
          Y: 0,
          cos: 1,
          sin: 0,
          tilt: 1,
          rise: 0,
          stretch: 1,
          ox: 0,
          oy: 0,
          scale,
          detailScale: 1,
        },
        0.5,
        true,
      );
      for (let x = 0; x < 125; x += 2) {
        const f = (x + 20) / 170;
        for (let y = 0; y < 84; y += 2) {
          const inside = y >= -10 + 90 * f - 1e-5 && y <= -10 + 100 * f + 1e-5 && -2 + 4 * f <= 0.5;
          const p = pick(x * scale, y * scale);
          assert.equal(!!p, inside);
          if (p) assert.ok(Math.abs(p[2] - (-2 + 4 * f)) < 1e-5);
        }
      }
    }
  }
});

test('rendering floors, walls, furniture and shadows keeps reference pixels and isolates tier memory', () => {
  // These RGBA digests come from the 0.19.1 CPU renderer on this synthetic scene.
  const ctx = rasterContext(96, 80);
  let pixels: Uint8ClampedArray | undefined;
  ctx.putImageData = (image: ImageData) => {
    pixels = image.data;
  };
  const floor = (h: number) =>
    terrain(
      [[h, 1, -400, -400, 400, -400, 400, 400, -400, 400]],
      [0],
      {
        slopes: {},
        clip: {},
        tiles: [],
        deck: [],
        walls: [[-67, -40, 140, -40, 140, 48, -67, 48]],
        caps: [0, 1, 2, 0, 2, 3],
        stairs: [],
      },
      [['bed', 170, -175, 0, 180, 130, 50, 0, 0]],
    );
  const a = floor(0),
    b = floor(-150);
  const view = {
    X: 48,
    Y: 40,
    cos: 0.8,
    sin: 0.6,
    tilt: 0.8,
    rise: 0.6,
    stretch: 1.5,
    ox: 0,
    oy: 0,
    scale: 12,
  };

  const render = (model: Surface, scale: number, cut: number, walls: boolean, reference: string) => {
    const pick = raster(ctx, model, { ...view, scale, detailScale: 12 }, cut, walls);
    assert.ok(pixels);
    assert.equal(createHash('sha256').update(pixels).digest('hex'), reference);

    return pick;
  };

  const full = '5038b504d62a6ab2108319958682fcafc8366f93dbd6e3b8c2cd01ddbb120981';
  render(a, 12, 10, true, full);
  const pick = render(a, 6, 10, true, '70ad648376fc1c1e5348971aa3be15a08a5b148a43f7055c376f82a6a73dde27');
  const atCenter = pick(48, 40);
  const lower = render(b, 12, 10, false, 'e0f440494068d1461a84a776d9a9102b3026fd862de4dcac6d5e74190b463d51');
  assert.equal(lower(48, 40)?.[2], -1.5);
  assert.deepEqual(pick(48, 40), atCenter);
  render(a, 12, 0.6, true, 'f8e44e9b6212a1798606e322611b2a371c33e6bf29a9837d52ed5e227b8f6c24');
  render(a, 12, 10, true, full);
});

test('tier I Great Bell spans the shaft on two supports without turning the opening into a floor', () => {
  const geo = geometry(1);
  const model = terrain(geo.data, geo.terrainMask, loadSurvey(1), entry(loadInteriors(), 0).props);
  const { xyz, propVertex } = model;
  function heights(x: number, z: number, radius: number) {
    const result = [];
    for (let i = propVertex; i < xyz.length; i += 3) {
      if (Math.hypot(entry(xyz, i) - x, entry(xyz, i + 1) - z) < radius) result.push(entry(xyz, i + 2));
    }
    return result;
  }
  const bell = heights(129.5, 242.5, 1.3);
  assert.ok(bell.length, 'missing suspended bell');
  assert.ok(Math.abs(Math.min(...bell) - 1.648) < 0.02);
  assert.ok(Math.abs(Math.max(...bell) - 4.429) < 0.02);
  for (const x of [127.25, 131.75]) {
    const column = heights(x, 242.5, 0.85);
    assert.ok(Math.min(...column) <= 0.05 && Math.max(...column) >= 3.29);
  }
  const pick = raster(
    rasterContext(100, 100),
    model,
    { X: 50, Y: 50, scale: 10, cos: 1, sin: 0, tilt: 1, rise: 0, stretch: 1, ox: 129.5, oy: 242.5 },
    1,
    true,
  );
  assert.equal(pick(50, 50), null);
});

test('cupboard bodies reach their local base on every tier, including tipped and recessed cabinets', () => {
  const survey = { slopes: {}, clip: {}, tiles: [], deck: [], walls: [], caps: [], stairs: [] };
  for (let tier = 1; tier <= 4; tier++) {
    const rows = containers(tier).filter(([, style]) => style === 'cupboard');
    assert.ok(rows.length > 0);
    for (const row of rows) {
      const [tid, , m, parts] = row;
      const scene = terrain([], [], survey, [], [], [row]);
      const { xyz } = scene;
      // Recover local Y using the exported up vector. Compressed matrices
      // can drift by a couple of millimetres over the height of a cupboard.
      const heights = [];
      for (let i = 0; i < xyz.length; i += 3) {
        const x = entry(xyz, i) - m[3] / 1000;
        const y = entry(xyz, i + 2) - m[7] / 1000;
        const z = entry(xyz, i + 1) - m[11] / 1000;
        heights.push(x * m[1] + y * m[5] + z * m[9]);
      }
      assert.ok(Math.abs(Math.min(...heights)) < 3, 'missing cupboard base ' + tid);
      const top = Math.max(...parts.map(([, y, , , h]) => y + h / 2));
      assert.ok(Math.abs(Math.max(...heights) - top) < 4, 'changed cupboard top ' + tid);
      assert.deepEqual(scene.sections, [[tid, 0, scene.faces.length]]);
      assert.equal(scene.floorCount, 0);
    }
  }
});

test('schematic cabinets fit the wall cut without moving real drawers, tipped frames or their footprint', () => {
  const survey = { slopes: {}, clip: {}, tiles: [], deck: [], walls: [], caps: [], stairs: [] };
  for (let tier = 1; tier <= 4; tier++) {
    const rows = containers(tier).filter(([, style]) => ['cupboard', 'safe', 'wall', 'shelf'].includes(style));
    for (const row of rows) {
      const [id, style, m] = row;
      const model = schematic([], [], survey, [], [row], []);
      const real = terrain([], [], survey, [], [], [row]);
      assert.deepEqual(model.xyz, real.xyz);
      assert.deepEqual(model.sections, real.sections);
      assert.deepEqual(model.faces, real.faces);
      assert.ok(model.diagram.every((v, i) => i % 3 === 2 || v === model.xyz[i]));
      const frame = model.frames.get(id);
      assert.ok(frame && frame.y === real.frames.get(id)?.y);
      const floor = style === 'shelf' ? 0 : m[7] / 1000;
      if (m[5] !== 1000 || frame.top - floor <= 1.1) {
        assert.deepEqual(model.diagram, model.xyz);
        continue;
      }
      const heights = model.diagram.filter((_, i) => i % 3 === 2);
      const top = Math.max(...heights);
      assert.ok(top < floor + 1.1, 'cabinet above schematic wall #' + id);
      if (style === 'cupboard' || style === 'safe') {
        // The rounded matrix can tilt the actual contact slightly below its origin.
        const bottom = Math.min(...real.xyz.filter((_, i) => i % 3 === 2));
        assert.equal(Math.min(...heights), bottom);
      }
      const cut = model.cabinets.get(id);
      assert.ok(cut);
      assert.ok(cut.height(frame.y) < top && cut.height(frame.y) > Math.min(...heights));
      if (id === 280630) {
        assert.equal(frame.y, 1.3);
        assert.ok(Math.abs(frame.top - 2.585) < 1e-5);
        assert.ok(Math.abs(top / 1.1 - 2.585 / 2.8) < 0.02);
        const view = {
          X: 100,
          Y: 100,
          scale: 40,
          cos: 1,
          sin: 0,
          tilt: 0.6,
          rise: 0.8,
          stretch: 1.5,
          ox: 78.25,
          oy: 207.5,
        };
        const ctx = rasterContext(200, 200);
        const pick = raster(ctx, model, view, 10, true);
        assert.equal(pick.container(90, 80), id);
        assert.equal(pick.container(90, 30), null);
        assert.equal(raster(ctx, model, { ...view, tilt: 1, rise: 0 }, 10, true).container(90, 100), id);
        assert.equal(raster(ctx, model, view, 10, true, false).container(90, 80), null);
      }
    }
    for (const shelf of entry(interiors, tier - 1).props.filter(([kind]) => kind === 'shelf')) {
      const { xyz, diagram } = schematic([], [], survey, [shelf], [], []);
      if (shelf[6] <= 110) assert.deepEqual(diagram, xyz);
      else {
        const heights = diagram.filter((_, i) => i % 3 === 2);
        assert.ok(Math.abs(Math.min(...heights) - shelf[3] / 100) < 1e-5);
        assert.ok(Math.max(...heights) < 1.1);
      }
    }
  }
});

test('furniture solids retain the height of their tops and include the supports omitted by the largest collider', () => {
  const survey = { slopes: {}, clip: {}, tiles: [], deck: [], walls: [], caps: [], stairs: [] };
  // Local measurements from the companion furniture colliders, in cm.
  for (const [kind, width, depth, height, base] of [
    ['bed', 124, 251, 22, 25],
    ['shelf', 74, 65, 80, 19],
    ['shelf', 171, 70, 80, 19],
    ['table', 200, 60, 20, 40],
    ['table', 200, 183, 14, 86],
  ] as const) {
    for (const floor of [-400, 0, 145]) {
      const model = terrain([], [], survey, [[kind, 10, 20, floor + base, width, depth, height, 35, 1]]);
      const heights = model.xyz.filter((_, i) => i % 3 === 2);
      assert.ok(Math.abs(Math.min(...heights) * 100 - floor) < 0.01, kind + ' support at ' + floor);
      const top = floor + base + height + (kind === 'bed' ? 6 : 0);
      assert.ok(Math.abs(Math.max(...heights) * 100 - top) < 0.01, kind + ' top at ' + floor);
    }
  }
});

test('statue plinths follow their rooms, while recessed statues stay on the wall', () => {
  const survey = { slopes: {}, clip: {}, tiles: [], deck: [], walls: [], caps: [], stairs: [] };
  for (const [tier, id, foot] of [
    [1, 321266, 0],
    [2, 306714, 0],
    [2, 318845, -200],
    [2, 291605, 45],
  ] as const) {
    const statue = entry(interiors, tier - 1).props.find((p) => p[8] === id);
    assert.ok(statue);
    const { xyz } = terrain([], [], survey, [statue]);
    const heights = xyz.filter((_, i) => i % 3 === 2);
    assert.ok(Math.abs(Math.min(...heights) * 100 - foot) < 0.01, 'plinth on ' + id);
    assert.ok(Math.abs(Math.max(...heights) * 100 - statue[3] - statue[6]) < 0.01);
  }
});

test('the lamp above each armor workbench attaches to its top instead of growing table legs', () => {
  const survey = { slopes: {}, clip: {}, tiles: [], deck: [], walls: [], caps: [], stairs: [] };
  for (const [tier, bench, lamp] of [
    [1, 242068, 331454],
    [2, 319058, 352023],
    [3, 323868, 361727],
    [4, 571544, 385034],
    [4, 465740, 572940],
  ] as const) {
    const props = entry(interiors, tier - 1).props;
    const table = props.find((p) => p[8] === bench);
    const arm = props.find((p) => p[8] === lamp);
    assert.ok(table && arm);
    const body = terrain([], [], survey, [table]);
    const light = terrain([], [], survey, [arm]);
    const highest = Math.max(...body.xyz.filter((_, i) => i % 3 === 2));
    const lowest = Math.min(...light.xyz.filter((_, i) => i % 3 === 2));
    assert.ok(Math.abs(highest - 1.15) < 0.001);
    assert.equal(lowest, highest);
    assert.ok(light.xyz.some((value, i) => i % 3 === 2 && Math.abs(value - 2.6) < 0.001));
  }
});

test('only supporting crates reappear under the tier IV stacks, without becoming loot or leaking through the veil', () => {
  const survey = { slopes: {}, clip: {}, tiles: [], deck: [], walls: [], caps: [], stairs: [] };
  const crates = entry(interiors, 3).props.filter(([kind]) => kind === 'crate');
  const rows = containers(4);
  const expected = [
    300828, 300829, 300841, 304069, 304074, 304430, 304882, 304888, 304899, 304900, 304901, 304923, 304924, 387920,
  ];
  const supports = crates.filter((p) => expected.includes(p[8]));
  assert.equal(supports.length, expected.length);
  const full = schematic([], [], survey, crates, rows, []);
  const reference = terrain([], [], survey, supports, [], rows);
  assert.deepEqual(full.xyz, reference.xyz);
  assert.deepEqual(full.sections, reference.sections);
  assert.equal(full.floorCount, 0);
  for (const key of expected) assert.equal(full.frames.has(key), false);
  const hidden = schematic([], [], survey, crates, [], []);
  assert.equal(hidden.faces.length, 0);
  const upper = rows.filter(([tid]) => tid === 298592 || tid === 298307);
  const pair = schematic([], [], survey, crates, upper, []);
  const bases = crates.filter((p) => [300828, 300829, 300841].includes(p[8]));
  assert.deepEqual(pair.xyz, terrain([], [], survey, bases, [], upper).xyz);
});

test('the short cabinet and workbench include the surfaces carrying the upper containers', () => {
  const survey = { slopes: {}, clip: {}, tiles: [], deck: [], walls: [], caps: [], stairs: [] };
  for (const [tier, id, upper, height] of [
    [1, 237544, 182488, 0.99],
    [2, 312956, 453829, 0.99],
    [3, 261844, 462574, 1.145],
  ] as const) {
    const prop = entry(interiors, tier - 1).props.find((p) => p[8] === id);
    const container = containers(tier).find(([tid]) => tid === upper);
    assert.ok(prop && container);
    const { xyz, sections, faces } = schematic([], [], survey, [prop], [container], []);
    const first = entry(sections, 0)[1];
    const end = entry(faces, first) * 3;
    const top = Math.max(...xyz.subarray(0, end).filter((_, i) => i % 3 === 2));
    const bottom = Math.min(...xyz.subarray(end).filter((_, i) => i % 3 === 2));
    assert.ok(Math.abs(top - height) < 0.001, 'missing worktop or shelf ' + id);
    assert.ok(Math.abs(bottom - top) <= 0.011);
  }
});

test('deep timber rooms have floors in the relief without adding navigation vertices', () => {
  const survey = { slopes: {}, clip: {}, tiles: [], deck: [], walls: [], caps: [], stairs: [] };
  for (const [id, x, z, y, width] of [
    [255881, 245.5, 188.5, -13, 12],
    [291895, 241.5, 200.5, -4, 8],
  ] as const) {
    const prop = entry(interiors, 0).props.find((p) => p[8] === id);
    assert.ok(prop);
    const model = schematic([], [], survey, [prop], [], []);
    assert.equal(model.floorCount, 0);
    assert.equal(model.wallStart, 8);
    assert.deepEqual([...model.xyz.subarray(0, 12)], [x, z, y, x + width, z, y, x + width, z + 8, y, x, z + 8, y]);
  }
});

test('jewellery boxes keep their own pick ranges above the measured furniture on each tier', () => {
  const survey = { slopes: {}, clip: {}, tiles: [], deck: [], walls: [], caps: [], stairs: [] };
  for (const [tier, ids] of [
    [1, [340961, 340960, 340966, 340962, 340955, 329068, 340959, 340956, 340964]],
    [2, [453831, 453833, 453834, 453838, 453830, 453835, 453836, 453832]],
    [3, [476162, 476163, 440639, 476164, 476161]],
    [4, [360165, 562299, 562302, 562301, 438296, 572001]],
  ] as const) {
    const rows = containers(tier);
    for (const id of ids) {
      const row = rows.find(([tid]) => tid === id);
      assert.ok(row);
      const model = schematic([], [], survey, [], [row], []);
      const [tid, first, last] = entry(model.sections, 0);
      assert.equal(tid, id);
      assert.equal(model.frames.size, 1);
      assert.ok(first > 0, 'missing support under ' + id);
      assert.equal(last - first, row[3].length * 160);
      const start = entry(model.faces, first) * 3;
      const top = Math.max(...model.xyz.subarray(0, start).filter((_, i) => i % 3 === 2));
      const bottom = Math.min(...model.xyz.subarray(start).filter((_, i) => i % 3 === 2));
      assert.ok(Math.abs(top - bottom) < 0.04, 'gap under ' + id + ' ' + (bottom - top));
      assert.equal(model.floorCount, 0);
    }
  }
});
