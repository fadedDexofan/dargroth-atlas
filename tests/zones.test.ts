import assert from 'node:assert/strict';
import { test } from 'vitest';
import { data, geometry, interiors, pointTiers } from '#tests/geometry-fixture';
import { entry } from '#atlas/entry';
import { validZones } from '#atlas/zones';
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
