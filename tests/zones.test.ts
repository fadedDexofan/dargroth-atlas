import assert from 'node:assert/strict';
import { test } from 'vitest';
import { data, geometry, interiors, pointTiers, rasterContext } from '#tests/geometry-fixture';
import { entry } from '#atlas/entry';
import { indexInteractions } from '#atlas/interactions';
import type { Row } from '#atlas/map-layers';
import { areas, activeAreas, paintAreas, validZones } from '#atlas/zones';
import { suspendedAnchors } from '#atlas/surface';

test('area overlays keep finite coordinates and reject incomplete shapes', () => {
  const empty = { rooms: {}, secrets: [], curses: [] };
  for (const fragment of [{ curses: [[0, 1]] }, { rooms: { 1: [1, 2, 3] } }, { secrets: [[1, 2, 3, 4, 5, NaN]] }]) {
    assert.equal(validZones([empty, empty, empty, { ...empty, ...fragment }]), false);
  }
  assert.equal(validZones([empty]), false);
});

test('zones cover confirmed tiles and beds and omit off-map transition triggers', () => {
  const zones = data('zones');
  assert.ok(validZones(zones));
  const tiers = pointTiers();
  for (const [tier, { secrets, curses, rooms }] of zones.entries()) {
    const geo = geometry(tier + 1);
    const points = entry(tiers, tier);
    for (const [x, z] of curses) {
      assert.ok(
        geo.terrainMask.some((i) => {
          const polygon = entry(geo.data, i);
          for (let j = 2; j < polygon.length; j += 2)
            if (Math.hypot(entry(polygon, j) / 100 - x, entry(polygon, j + 1) / 100 - z) < 10) return true;
          return false;
        }),
        'Off-map curse in tier ' + (tier + 1) + ' at ' + x + ', ' + z,
      );
    }
    for (const [id, ring] of Object.entries(rooms)) {
      const bed = points.find((row) => row[9] === Number(id) && row[7] === 'SleepingPlace' && row[6]);
      assert.ok(bed);
      let inside = false;
      for (let i = 0; i < ring.length; i += 2) {
        const j = (i + 2) % ring.length;
        const x = entry(ring, i),
          z = entry(ring, i + 1),
          u = entry(ring, j),
          v = entry(ring, j + 1);
        if (z > bed[2] * 100 !== v > bed[2] * 100 && bed[1] * 100 < x + ((u - x) * (bed[2] * 100 - z)) / (v - z))
          inside = !inside;
      }
      assert.ok(inside, id);
    }
    for (const tile of secrets) {
      assert.equal(tile.length, 8);
      for (let i = 0; i < 8; i += 2)
        assert.ok(
          Math.abs(
            Math.hypot(entry(tile, i) - entry(tile, (i + 2) % 8), entry(tile, i + 1) - entry(tile, (i + 3) % 8)) - 400,
          ) < 2,
        );
    }
    assert.deepEqual(
      [secrets.length, curses.length, Object.keys(rooms).length],
      entry(
        [
          [12, 0, 14],
          [7, 26, 14],
          [2, 37, 10],
          [7, 1, 7],
        ],
        tier,
      ),
    );
  }
});

test('the suspended bell uses its own body pivot in both cameras', () => {
  const anchors = suspendedAnchors(entry(interiors(), 0).props);
  assert.equal(anchors.get(308259), 3.29);
  assert.equal(anchors.get(352892), undefined);
  assert.equal(anchors.size, 1);
});

test('wooden rest floors match the projected mesh area and keep cave beds as points', () => {
  const zones = data('zones');
  assert.ok(validZones(zones));
  // Independent triangle projections from seven wood floors, in square metres.
  for (const [tier, id, area] of [
    [1, 208808, 96],
    [1, 208811, 96],
    [1, 208816, 96],
    [2, 286564, 32],
    [3, 275864, 64],
    [4, 303839, 96],
    [4, 303844, 96],
    [4, 491960, 64],
  ] as const) {
    const ring = entry(zones, tier - 1).rooms[id];
    assert.ok(ring);
    let doubleArea = 0;
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      doubleArea += entry(ring, i) * entry(ring, j + 1) - entry(ring, i + 1) * entry(ring, j);
    }
    assert.ok(Math.abs(Math.abs(doubleArea) / 20000 - area) < 0.1, String(id));
  }
  assert.deepEqual(entry(zones, 0).rooms[208811], entry(zones, 0).rooms[208816]);
  assert.equal(entry(zones, 2).rooms[404681], undefined);
  assert.equal(entry(zones, 3).rooms[464221], undefined);
});

function zoneCanvas() {
  const ctx = rasterContext(600, 400);
  const strokes: number[] = [];
  let edges = 0,
    circles = 0,
    drops = 0;
  ctx.beginPath = () => {
    edges = 0;
  };
  ctx.lineTo = ctx.closePath = () => {
    edges++;
  };
  ctx.bezierCurveTo = () => {
    drops++;
  };
  ctx.arc = () => {
    circles++;
  };
  ctx.stroke = () => {
    strokes.push(edges);
  };
  return { ctx, strokes, symbols: () => [circles, drops] };
}

test('secret floor outlines exclude shared tile edges on every tier', ({ onTestFinished }) => {
  onTestFinished(() => activeAreas.clear());
  const zones = data('zones');
  assert.ok(validZones(zones));
  activeAreas.add('secrets');
  const index = indexInteractions({ anchors: {}, arrivals: {}, unsafeRest: [], boxes: {}, links: [] }, []);
  for (const [tier, zone] of zones.entries()) {
    const { ctx, strokes } = zoneCanvas();
    const layer = areas(zone, [], index);
    const project = (x: number, z: number): [number, number] => [x, z];
    paintAreas(ctx, layer, project, 2, Infinity, 1);
    paintAreas(ctx, layer, project, 0, -1, 1);
    assert.equal(strokes.length, 0);
    assert.deepEqual(paintAreas(ctx, layer, project, 1, 0, 1), []);
    // Four sides per tile, less both copies of every shared side.
    assert.equal(
      strokes.reduce((sum, n) => sum + n, 0),
      entry([24, 18, 6, 24], tier),
    );
  }
});

test('only known rest sites get a symbol, and two beds share one room fill', ({ onTestFinished }) => {
  onTestFinished(() => activeAreas.clear());
  const points: Row[] = [
    [1, 1, 2, 0, '', 0, 1, 'SleepingPlace', '', 1],
    [1, 2, 2, 0, '', 0, 1, 'SleepingPlace', '', 2],
    [1, 5, 6, -4, '', 0, 1, 'SleepingPlace', '', 3],
    [1, 3, 2, 0, '', 0, 1, 'SleepingPlace', '', 4],
    [1, 3, 2, 0, '', 0, 0, 'SleepingPlace', '', 5],
    [3, 0, 2, 0, '', 0, 1, 'Door', '', 6],
    [21, 3, 2, 0, '', 0, 1, 'ReservoirTapAction', '', 7],
    [21, 8, 2, 2, '', 0, 1, 'ReservoirTapAction', '', 8],
    [21, 4, 2, 0, '', 0, 0, 'ReservoirTapAction', '', 9],
    [1, 6, 6, 0, '', 0, 1, 'SleepingPlace', '', 10],
  ];
  const index = indexInteractions(
    {
      unsafeRest: [3, 5, 10],
      arrivals: {},
      links: [
        [1, 'shelter', 6],
        [2, 'shelter', 6],
      ],
      boxes: {},
      anchors: { 7: [5, 4, 1.55] },
    },
    points,
  );
  const room = [0, 0, 400, 0, 400, 400, 0, 400];
  const layer = areas(
    {
      rooms: { 1: room, 2: room.slice(), 10: [500, 500, 700, 500, 700, 700, 500, 700] },
      secrets: [],
      curses: [
        [2, 3, 2],
        [2, 4, -3],
      ],
    },
    points,
    index,
  );
  const { ctx, strokes, symbols } = zoneCanvas();
  const draw = (filter = 0, cut = Infinity, zoom = 1) =>
    paintAreas(ctx, layer, (x, z, h) => [x, z - h], filter, cut, zoom);
  assert.deepEqual(draw(), []);
  assert.deepEqual(strokes, []);
  activeAreas.add('rest');
  assert.deepEqual(
    draw().map((hit) => [hit.row[9], hit.radius]),
    [
      [1, 15],
      [2, 15],
    ],
  );
  assert.equal(strokes.filter((n) => n === 4).length, 1);
  assert.deepEqual(symbols(), [2, 0]);
  activeAreas.add('risk');
  assert.deepEqual(
    draw(2, 0, 40).map((hit) => [hit.row[9], hit.radius]),
    [[3, 21]],
  );
  activeAreas.add('water');
  assert.deepEqual(
    draw(3).map((hit) => [hit.row[9], hit.x, hit.y]),
    [[8, 8, 0]],
  );
  assert.deepEqual(draw(1).at(-1), { row: points[6], x: 5, y: 2.45, radius: 15 });
  assert.deepEqual(
    draw(1, 1.5).map((hit) => hit.row[9]),
    [1, 2, 10],
  );
  assert.deepEqual(symbols(), [6, 2]);
  activeAreas.clear();
  activeAreas.add('curses');
  const crosses = zoneCanvas();
  assert.deepEqual(
    paintAreas(crosses.ctx, layer, (x, z) => [x, z], 2, 0, 1),
    [],
  );
  assert.deepEqual(crosses.strokes, [2, 2]);
});
