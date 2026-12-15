import { test } from 'vitest';
import assert from 'node:assert/strict';
import type { Pixel, Rect } from '#atlas/comparison';
import type { Row } from '#atlas/map-layers';
import { entry } from '#atlas/entry';
import { data, interiors, objectData, pointTiers, rasterContext, record, row } from '#tests/geometry-fixture';
import { translator } from '#atlas/locales';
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
} from '#atlas/comparison';

type Location = Parameters<typeof measureLink>[0];

function light(value: unknown): value is [number, number, number, number, ...unknown[]] {
  return Array.isArray(value) && value.length >= 4 && value.slice(0, 4).every(Number.isFinite);
}

function link(value: unknown): value is [number, string, number | string] {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    Number.isInteger(value[0]) &&
    typeof value[1] === 'string' &&
    (Number.isInteger(value[2]) || typeof value[2] === 'string')
  );
}

test('North is decreasing Z and measurements keep vertical separation', () => {
  const start: Location = [4, 1, 2, 3];
  for (const [x, z, direction] of [
    [1, 0, 0],
    [2, 1, 1],
    [3, 2, 2],
    [1, 4, 4],
    [-1, 2, 6],
    [1, 2, null],
  ] as const) {
    const end: Location = [4, x, z, 7];
    const link = measureLink(start, end);
    assert.equal(link.direction, direction);
    assert.equal(link.rise, 4);
    assert.equal(measureLink(end, start).rise, -4);
    assert.equal(link.distance, Math.hypot(x - 1, z - 2, 4));
  }
});

test('Marker links use localized distances and omit empty bearings and rounded-zero height changes', () => {
  const origin: Location = [4, 1, 2, 3];
  const ru = objectData('ru');
  const { compass } = ru;
  assert.ok(Array.isArray(compass) && compass.length === 8 && compass.every((s: unknown) => typeof s === 'string'));
  const unit = ru[' m'];
  assert.ok(typeof unit === 'string');
  const label = (target: Location) => describeLink(origin, target, translator(ru), compass);
  assert.equal(label([4, 1, 2, 7]), `4.0${unit} · ↑ 4.0${unit}`);
  assert.equal(label([4, 4, 2, -1]), `${compass[2]} · 5.0${unit} · ↓ 4.0${unit}`);
  assert.equal(label([4, 1, 0, 3.04]), `${compass[0]} · 2.0${unit}`);
});

test('Both endpoints fit the relief viewport, including tall shafts and coincident markers', () => {
  const poi = pointTiers();
  const items = interiors();
  const lights = data('lights');
  const scenes = data('interactions');
  assert.ok(Array.isArray(lights) && Array.isArray(scenes));
  const ctx = rasterContext(1280, 640);
  let checked = 0;
  let shelterLinks = 0;
  for (const [tier, scene] of (scenes as unknown[]).entries()) {
    assert.ok(record(scene) && Array.isArray(scene.points) && scene.points.every(row));
    assert.ok(Array.isArray(scene.links) && scene.links.every(link));
    const sources: unknown = lights[tier];
    assert.ok(Array.isArray(sources) && sources.every(light));
    const rows = [
      ...entry(poi, tier),
      ...entry(items, tier).items,
      ...scene.points,
      ...sources.map(([x, z, h, id]): Row => [16, x, z, h, '', 0, 1, '', '', 'light-' + id]),
    ];
    const byId = new Map(rows.map((row) => [row[9], row]));
    for (const [a, kind, b] of scene.links) {
      const first = byId.get(a),
        second = byId.get(b);
      assert.ok(first && second, 'missing linked marker ' + a + ' or ' + b);
      for (const [w, h] of [
        [320, 335],
        [480, 169],
        [488, 142],
        [1280, 640],
      ] as const) {
        for (const [yaw, pitch, stretch] of [
          [-0.48, 0.87, 1.5],
          [0, Math.PI / 2, 1],
          [1.1, 0.2, 5],
          [2.7, 0.7, 1.5],
        ] as const) {
          const { ox, oy, scale } = pairView(first, second, w, h, yaw, pitch, stretch);
          assert.ok(scale > 0 && scale <= 75);
          const points = [first, second].map(([, u, v, h]) => ({ u, v, h }));
          const project = (x: number, z: number, y: number): Pixel => [
            w / 2 + scale * ((x - ox) * Math.cos(yaw) - (z - oy) * Math.sin(yaw)),
            h / 2 +
              scale *
                (((x - ox) * Math.sin(yaw) + (z - oy) * Math.cos(yaw)) * Math.sin(pitch) -
                  y * stretch * Math.cos(pitch)),
          ];
          const targets: Parameters<typeof drawPair>[4] = [];
          const controls: Rect[] = [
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
          drawPair(ctx, entry(points, 0), entry(points, 1), project, targets, labels);
          for (const { x, y } of targets) {
            assert.ok(x >= 22 && x <= w - 22 && y >= 22 && y <= h - 22);
            assert.ok(!controls.some(([l, r, t, d]) => x >= l - 8 && x <= r + 8 && y >= t - 8 && y <= d + 8));
          }

          const [A, B] = targets;
          assert.ok(A && B);
          assert.ok(A.radius !== undefined && B.radius !== undefined);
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

      if (kind === 'shelter') shelterLinks++;
      else checked++;
    }
  }

  assert.equal(checked, 923);
  assert.equal(shelterLinks, 38);
  const p: Location = [4, 1, 1, 2];
  assert.equal(pairView(p, p, 320, 335, 0, 0.8, 2).scale, 75);
});

test('marker summaries use same-tier hero distance and never display rounded zero elevation', () => {
  const tr = (s: string) => s;
  const live = { tier: 2, point: [2, 6], y: 4 };
  const point = { x: 2, z: 3, y: 0, title: 'Chest' };
  const summary = (tier: number, hero: Parameters<typeof markerSummary>[2]) =>
    markerSummary(point, tier, hero, 'Containers', '', tr);
  assert.equal(summary(1, live), 'Containers · From hero 5.0 m');
  assert.equal(summary(0, live), 'Containers');
  // External snapshots can lack elevation even though the typed UI expects it.
  const missingHeight = { ...live };
  Reflect.set(missingHeight, 'y', null);
  assert.equal(summary(1, missingHeight), 'Containers');
  assert.equal(summary(1, null), 'Containers');
  for (const y of [0, -0.01, 0.049, NaN]) assert.equal(elevation(y, tr), '');
  assert.equal(Reflect.apply(elevation, undefined, [undefined, tr]), '');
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
  const controls: Rect[] = [
    [-18, 235, 0, 107],
    [530, 640, 0, 115],
    [0, 128, 252, 362],
  ];
  const labels: Pixel[] = [];
  for (const [x, y] of [
    [300, 150],
    [630, 18],
    [0, 30],
    [25, 43],
    [135, 18],
    [51, 320],
    [631, 244],
  ] as const) {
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
  const controls: Rect[] = [
    [-8, 245, 0, 76],
    [312, w, 0, 240],
    [0, 160, h - 52, h],
  ];
  const labels: Pixel[] = [
    [195, 325],
    [225, 355],
    [65, 105],
    [303, 212],
    [186, 574],
  ];
  for (const rects of [[], controls, [[0, w, 0, h]]] satisfies Rect[][]) {
    for (const [x, y] of [
      [195, 325],
      [14, 14],
      [90, 0],
      [365, 15],
      [0, h],
      [w, h],
      [260.3, 315.2],
    ] as const) {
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
      const distance = ([a, b]: Pixel) => (x - a) ** 2 + (y - b) ** 2;
      const valid = xs
        .flatMap((a) => ys.map((b): Pixel => [a, b]))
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
