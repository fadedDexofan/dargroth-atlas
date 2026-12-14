import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { translator } from '../web/src/locales.js';
import {
  drawPair,
  placePair,
  placeLabel,
  measureLink,
  describeLink,
  pairView,
  markerSummary,
  elevation,
  closestBadge,
} from '../web/src/comparison.js';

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

test('Marker links use localized distances and omit empty bearings and rounded-zero height changes', () => {
  const origin = [4, 1, 2, 3];
  const ru = JSON.parse(readFileSync('web/data/v0.4/ru.json', 'utf8'));
  const unit = ru[' m'];
  const label = (target) => describeLink(origin, target, translator(ru), ru.compass);
  assert.equal(label([4, 1, 2, 7]), `4.0${unit} · ↑ 4.0${unit}`);
  assert.equal(label([4, 4, 2, -1]), `${ru.compass[2]} · 5.0${unit} · ↓ 4.0${unit}`);
  assert.equal(label([4, 1, 0, 3.04]), `${ru.compass[0]} · 2.0${unit}`);
});

test('Both endpoints fit the relief viewport, including tall shafts and coincident markers', () => {
  const data = (name) => JSON.parse(readFileSync('web/data/v0.4/' + name + '.json', 'utf8'));
  const poi = data('places').poi,
    lights = data('lights'),
    interiors = data('interiors');
  const ctx = new Proxy({}, { get: () => () => {} });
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
        [480, 169],
        [488, 142],
        [1280, 640],
      ]) {
        for (const [yaw, pitch, stretch] of [
          [-0.48, 0.87, 1.5],
          [0, Math.PI / 2, 1],
          [1.1, 0.2, 5],
          [2.7, 0.7, 1.5],
        ]) {
          const { ox, oy, scale } = pairView(first, second, w, h, yaw, pitch, stretch);
          assert.ok(scale > 0 && scale <= 75);
          const points = [first, second].map(([, u, v, h]) => ({ u, v, h }));
          const project = (x, z, y) => [
            w / 2 + scale * ((x - ox) * Math.cos(yaw) - (z - oy) * Math.sin(yaw)),
            h / 2 +
              scale *
                (((x - ox) * Math.sin(yaw) + (z - oy) * Math.cos(yaw)) * Math.sin(pitch) -
                  y * stretch * Math.cos(pitch)),
          ];
          const targets = [];
          const controls = [
            [-8, 245, 0, 76],
            [w - (h < 250 ? 222 : 78), w, 0, h < 250 ? 76 : 240],
            [0, 160, h - 52, h],
          ];
          const labels = placePair(
            points.map((p) => project(p.u, p.v, p.h)),
            w,
            h,
            controls,
          );
          drawPair(ctx, ...points, project, targets, labels);
          for (const { x, y } of targets) {
            assert.ok(x >= 22 && x <= w - 22 && y >= 22 && y <= h - 22);
            assert.ok(!controls.some(([l, r, t, d]) => x >= l - 8 && x <= r + 8 && y >= t - 8 && y <= d + 8));
          }

          const [A, B] = targets;
          assert.ok(
            Math.hypot(A.x - B.x, A.y - B.y) >= A.radius + B.radius,
            'overlapping hit areas for ' + a + ' and ' + b,
          );
          for (const [, x, z, y] of [first, second]) {
            const u = scale * ((x - ox) * Math.cos(yaw) - (z - oy) * Math.sin(yaw));
            const v =
              scale *
              (((x - ox) * Math.sin(yaw) + (z - oy) * Math.cos(yaw)) * Math.sin(pitch) - y * stretch * Math.cos(pitch));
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

test('camera labels avoid toolbars and viewport edges without moving reachable pins', () => {
  const controls = [
    [-18, 235, 0, 107],
    [530, 640, 0, 115],
    [0, 128, 252, 362],
  ];
  const labels = [];
  for (const [x, y] of [
    [300, 150],
    [630, 18],
    [0, 30],
    [25, 43],
    [135, 18],
    [51, 320],
    [631, 244],
  ]) {
    const [u, v] = placeLabel(x, y, 640, 362, controls, labels, 18, 32);
    assert.ok(u >= 18 && u <= 622 && v >= 18 && v <= 344);
    assert.ok(!controls.some(([l, r, t, b]) => u >= l && u <= r && v >= t && v <= b));
    assert.ok(!labels.some(([a, b]) => Math.hypot(a - u, b - v) < 32));
    labels.push([u, v]);
  }

  assert.deepEqual(labels[0], [300, 150]);
});

test('label search matches exhaustive columns, including ties and fully covered views', () => {
  const w = 390,
    h = 650,
    margin = 14,
    gap = 30;
  const controls = [
    [-8, 245, 0, 76],
    [312, w, 0, 240],
    [0, 160, h - 52, h],
  ];
  const labels = [
    [195, 325],
    [225, 355],
    [65, 105],
    [303, 212],
    [186, 574],
  ];
  for (const rects of [[], controls, [[0, w, 0, h]]]) {
    for (const [x, y] of [
      [195, 325],
      [14, 14],
      [90, 0],
      [365, 15],
      [0, h],
      [w, h],
      [260.3, 315.2],
    ]) {
      const xs = [
        x,
        margin,
        w - margin,
        ...rects.flatMap(([a, b]) => [a - 1, b + 1]),
        ...labels.flatMap(([a]) => [a - gap, a + gap]),
      ];
      const ys = [
        y,
        margin,
        h - margin,
        ...rects.flatMap(([, , a, b]) => [a - 1, b + 1]),
        ...labels.flatMap(([, b]) => [b - gap, b + gap]),
      ];
      const distance = ([a, b]) => (x - a) ** 2 + (y - b) ** 2;
      const valid = xs
        .flatMap((a) => ys.map((b) => [a, b]))
        .filter(
          ([a, b]) =>
            a >= margin &&
            a <= w - margin &&
            b >= margin &&
            b <= h - margin &&
            rects.every(([l, r, t, d]) => a < l || a > r || b < t || b > d) &&
            labels.every(([u, v]) => (a - u) ** 2 + (b - v) ** 2 >= gap ** 2),
        );
      valid.sort((a, b) => distance(a) - distance(b));
      assert.deepEqual(placeLabel(x, y, w, h, rects, labels, margin, gap), valid[0] ?? [x, y]);
    }
  }
});
