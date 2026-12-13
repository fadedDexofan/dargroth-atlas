import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  measureLink,
  pairView,
  markerSummary,
  elevation,
  closestBadge,
} from '../docs/src/comparison.js';

test('North is decreasing Z and measurements keep vertical separation', () => {
  const start = [4, 1, 2, 3];
  for (const [x, z, direction] of [
    [1, 0, 0],
    [2, 1, 1],
    [3, 2, 2],
    [1, 4, 4],
    [-1, 2, 6],
    [1, 2, null],
  ]) {
    const end = [4, x, z, 7];
    const link = measureLink(start, end);
    assert.equal(link.direction, direction);
    assert.equal(link.rise, 4);
    assert.equal(measureLink(end, start).rise, -4);
    assert.equal(link.distance, Math.hypot(x - 1, z - 2, 4));
  }
});

test('Both endpoints fit the relief viewport, including tall shafts and coincident markers', () => {
  const data = (name) => JSON.parse(readFileSync('docs/data/v0.4/' + name + '.json', 'utf8'));
  const poi = data('places').poi,
    lights = data('lights'),
    interiors = data('interiors');
  let checked = 0;
  for (const [tier, scene] of data('interactions').entries()) {
    const rows = [
      ...poi[tier],
      ...interiors[tier].items,
      ...scene.points,
      ...lights[tier].map(([x, z, h, id]) => [16, x, z, h, '', 0, 1, '', '', 'light-' + id]),
    ];
    const byId = new Map(rows.map((row) => [row[9], row]));
    for (const [a, , b] of scene.links) {
      const first = byId.get(a),
        second = byId.get(b);
      for (const [w, h] of [
        [320, 335],
        [488, 142],
        [1280, 640],
      ]) {
        for (const [yaw, pitch, stretch] of [
          [-0.48, 0.87, 1.5],
          [0, Math.PI / 2, 1],
          [1.1, 0.2, 5],
        ]) {
          const { ox, oy, scale } = pairView(first, second, w, h, yaw, pitch, stretch);
          assert.ok(scale > 0 && scale <= 75);
          for (const [, x, z, y] of [first, second]) {
            const u = scale * ((x - ox) * Math.cos(yaw) - (z - oy) * Math.sin(yaw));
            const v =
              scale *
              (((x - ox) * Math.sin(yaw) + (z - oy) * Math.cos(yaw)) * Math.sin(pitch) -
                y * stretch * Math.cos(pitch));
            assert.ok(Math.abs(u) <= w / 2 - 32 && Math.abs(v) <= h / 2 - 24);
          }
        }
      }

      checked++;
    }
  }

  assert.equal(checked, 918);
  const p = [4, 1, 1, 2];
  assert.equal(pairView(p, p, 320, 335, 0, 0.8, 2).scale, 75);
});

test('marker summaries use same-tier hero distance and never display rounded zero elevation', () => {
  const tr = (s) => s;
  const live = { tier: 2, point: [2, 6], y: 4 };
  const point = { x: 2, z: 3, y: 0, title: 'Chest' };
  const summary = (tier, hero) => markerSummary(point, tier, hero, 'Containers', '', tr);
  assert.equal(summary(1, live), 'Containers · From hero 5.0 m');
  assert.equal(summary(0, live), 'Containers');
  assert.equal(summary(1, { ...live, y: null }), 'Containers');
  assert.equal(summary(1, null), 'Containers');
  for (const y of [0, -0.01, 0.049, undefined, NaN]) assert.equal(elevation(y, tr), '');
  assert.equal(elevation(-1.26, tr), 'Height −1.3 m');
  assert.equal(elevation(0.2, tr), 'Height +0.2 m');
  assert.equal(markerSummary({ ...point, step: 0 }, 1, null, '', '', tr), 'Route step 1');
});

test('taps near two badges prefer the nearest center and respect the hit radius', () => {
  const badges = [
    { u: 0, v: 1 },
    { u: 22, v: 1 },
  ];
  assert.equal(closestBadge(badges, 13, 1, 14), badges[1]);
  assert.equal(closestBadge(badges, 8, 1, 14), badges[0]);
  assert.equal(closestBadge(badges, 0, 15, 14), undefined);
});
