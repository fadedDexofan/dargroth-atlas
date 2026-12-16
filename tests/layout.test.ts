import { badgeProximity } from '#atlas/comparison';
import { test } from 'vitest';
import * as current from '#atlas/interiors';
import type { Pixel, Rect } from '#atlas/comparison';
import { entry } from '#atlas/entry';
import { places, interiors } from '#tests/geometry-fixture';
import assert from 'node:assert/strict';
import { layoutPoints as referenceLayout } from '#tests/reference-layout';

const tiers = places().poi;
const items = interiors();
let seed = 312232;
const rng = () => ((seed = (1664525 * seed + 1013904223) >>> 0) >>> 0) / 4294967296;
test('WASM preserves projected markers, priority, control clearance and connector visibility', () => {
  for (const [index, tier] of tiers.entries()) {
    const rows = [...tier, ...entry(items, index).items].sort((a, b) => b[0] - a[0]);
    for (let i = 0; i < 80; i++) {
      const w = entry([321, 430, 740, 1024, 1920], i % 5),
        h = w > 740 ? 650 : 813;
      const rot = Math.PI * 2 * rng(),
        cos = Math.cos(rot),
        sin = Math.sin(rot),
        zoom = entry([0.2, 3, 6, 11.999, 12, 18, 42, 100, 220], i % 9);
      const point = entry(rows, Math.floor(rows.length * rng()));
      const x = w / 2 - zoom * (cos * point[1] - sin * point[2]),
        y = h / 2 - zoom * (cos * point[2] + sin * point[1]);
      const project = (u: number, v: number, yh = 0): Pixel => [
        x + zoom * (cos * u - sin * v),
        y + zoom * (cos * v + sin * u) - (i % 2 ? yh * zoom : 0),
      ];
      const left = w - 100,
        top = h - 130;
      const rects: Rect[] = [
        [left, w, top, h],
        [0, 35, h - 50, h],
      ];
      const blocked: (x: number, y: number) => boolean =
        i % 2
          ? (u, v) => rects.some(([a, b, c, d]) => u >= a && u <= b && v >= c && v <= d)
          : (u, v) => u > left && v > top;
      const spots: Pixel[] = Array.from({ length: 15 }, (): Pixel => [w * rng(), h * rng()]);
      const first = referenceLayout(rows, project, w, h, spots, zoom, blocked);
      const second = current.layoutPoints(
        rows,
        project,
        w,
        h,
        spots,
        zoom,
        i % 2 ? rects : [],
        i % 2 ? undefined : { x, y, cos, sin, left, top },
      );
      for (const b of first) b.connector = !first.some((c) => Math.hypot(b.x - c.u, b.y - c.v) < 12);
      assert.deepEqual(second, first);
    }
  }
});

test('dense phone layouts retain selectable points after exhausting spiral positions', () => {
  for (const [tier, x0, y0, zoom, ids] of [
    [0, 153.79, 184.58, 6, [272024]],
    [2, 127.65, 109.53, 4, [271449, 321103]],
  ] as const) {
    const rows = [...entry(tiers, tier), ...entry(items, tier).items].sort((a, b) => b[0] - a[0]);
    const x = 215 - zoom * x0,
      y = 350 - zoom * y0;
    const project = (u: number, v: number): Pixel => [x + zoom * u, y + zoom * v];
    const bins = current.layoutPoints(rows, project, 430, 700, [[215, 350]], zoom, [], {
      left: 330,
      top: 570,
      x,
      y,
      cos: 1,
      sin: 0,
    });
    for (const id of ids) assert.equal(bins.flatMap((b) => b.rows).filter((r) => r[9] === id).length, 1, 'point ' + id);
  }
});

test('Tilted views retain crowded points under controls without importing off-screen rows', () => {
  const controls = [[0, 100, 0, 105]];
  const project = (x: number, y: number): Pixel => [x, y];
  const rows: [number, number, number, number][] = [
    [2, 5, 5, 0],
    [5, 9, 9, 0],
    [15, 6, 4, 0],
    [4, 120, 90, 0],
    [6, 210, 80, 0],
    [4, -1, 50, 0],
  ];
  const bins = current.layoutScene(rows, project, 200, 170, [[119, 100]], 2, controls);
  const placed = bins.flatMap((bin) => bin.rows);
  assert.equal(placed.length, 4);
  for (const row of rows.slice(0, 4)) assert.ok(placed.includes(row));
  for (const { u, v } of bins) {
    assert.ok(u > 100 || v > 105);
    assert.ok(Math.hypot(u - 119, v - 100) >= 30);
  }
});

test('marker controls cannot inherit coordinates from an earlier frame or overwrite the next rectangle', () => {
  const project = (x: number, z: number): Pixel => [x, z];
  const place = (rect: number[]) =>
    current.layoutPoints([[2, 100, 100, 0]], project, 320, 430, [], 0, [rect, [200, 240, 60, 160]]);
  const short = [80, 120, 60, 80];
  const tall = [80, 120, 60, 160];
  const clear = place(short);
  const shifted = place(tall);
  assert.notDeepEqual(clear, shifted);
  for (const previous of [short, tall]) {
    for (const malformed of [[], [80], [80, 120], [80, 120, 60], [80, 120, 60, 160, 200]]) {
      const expected = place(previous);
      assert.throws(() => place(malformed), { name: 'RangeError', message: /control rectangle/ });
      assert.deepEqual(place(previous), expected);
    }
  }
});

test('badge proximity matches the full scan as steps, clusters and notes join a frame', () => {
  for (const width of [320, 1280, 1920]) {
    const points: Pixel[] = [];
    const near = badgeProximity(points, width);
    function check(x: number, y: number) {
      for (const radius of [15, 31] as const) {
        const expected = points.some(([u, v]) => Math.hypot(x - u, y - v) < radius);
        assert.equal(near(x, y, radius), expected);
      }
    }

    check(0, 0);
    for (let i = 0; i < 520; i++) {
      const x = ((i * 71) % width) + 0.25;
      const y = ((i * 97) % 800) - 0.25;
      if (i === 32)
        points.push(
          ...entry(tiers, 0)
            .slice(0, 123)
            .map((r): Pixel => [r[1], r[2]]),
        );
      check(x, y);
      points.push([x, y]);
      check(x, y);
      check(x - 9, y + 12);
      check(x + 31, y);
      check(x + 30.999, y);
      check(x - 15.1, y - 15.1);
    }
  }
});

test('badge clearance preserves hypot rounding on the last pixel for both radii', () => {
  for (const count of [1, 32]) {
    const points = Array.from({ length: count }, (): Pixel => [0, 0]);
    const near = badgeProximity(points, 1280);
    for (const radius of [15, 31] as const) {
      for (const distance of [radius - 1, radius]) {
        for (let i = 0; i < 256; i++) {
          const angle = (i * Math.PI) / 128;
          for (const offset of [-Number.EPSILON, 0, Number.EPSILON]) {
            const r = distance * (1 + offset);
            const x = Math.cos(angle) * r;
            const y = Math.sin(angle) * r;
            assert.equal(near(x, y, radius), Math.hypot(x, y) < radius);
          }
        }
      }
    }
  }
});
