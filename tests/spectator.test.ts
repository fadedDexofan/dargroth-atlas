import { entry } from '#atlas/entry';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { rooms } from '#atlas/rooms';
import { fitTier, flyDelta, furnitureBatches, orbitFit, fov } from '#atlas/spectator';
import { reliefTile, beyondRooms } from '#atlas/walk';
import { terrain } from '#atlas/surface';
import type { Furniture } from '#atlas/containers';
import type { Survey } from '#atlas/surface';

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function data(name: string) {
  const url = new URL('../web/data/v0.4/' + name + '.json', import.meta.url);
  const value: unknown = JSON.parse(readFileSync(url, 'utf8'));
  assert.ok(record(value), name);
  return value;
}

function numbers(value: unknown): value is number[] {
  return Array.isArray(value) && value.every(Number.isFinite);
}

function rows(value: unknown): value is number[][] {
  return Array.isArray(value) && value.every(numbers);
}

function indexed(value: unknown): value is Record<number, number[]> {
  return record(value) && Object.values(value).every(numbers);
}

function model(tier: number) {
  const geometry = data('geometry-' + tier);
  const { clip, slopes, stairs, tiles, deck, walls, caps } = data('survey-' + tier);
  assert.ok(rows(geometry.data) && numbers(geometry.terrainMask));
  assert.ok(indexed(clip) && indexed(slopes));
  assert.ok(rows(stairs) && rows(tiles) && rows(walls));
  assert.ok(numbers(deck) && numbers(caps));
  const survey: Survey = { clip, slopes, stairs, tiles, deck, walls, caps };
  return terrain(geometry.data, geometry.terrainMask, survey);
}

function shape(value: unknown): value is Furniture['shapes'][number] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === 'string' &&
    rows(value[1]) &&
    value[1].every((box) => box.length === 6)
  );
}

function furniture(tier: number): Furniture {
  const { shapes, instances } = data('furniture-' + tier);
  assert.ok(Array.isArray(shapes) && shapes.every(shape) && rows(instances));
  return { shapes, instances };
}

test('flight follows the view vector with bounded speed even looking straight down', () => {
  for (let i = -12; i <= 12; i++) {
    const pitch = (i * Math.PI) / 24;
    for (const yaw of [0, 0.73, Math.PI, -Math.PI / 2]) {
      const d = flyDelta(yaw, pitch, 0, 1, 0, 7);
      assert.ok(Math.abs(Math.hypot(...d) - 7) < 1e-9);
      assert.ok(Math.abs(d[1] - 7 * Math.sin(pitch)) < 1e-9);
      assert.ok(Math.hypot(...flyDelta(yaw, pitch, 1, 1, -1, 7)) <= 7 + 1e-9);
    }
  }
});
for (const n of [1, 2, 3, 4]) {
  test('tier ' + n + ' fits every navigation vertex on mobile and desktop', () => {
    const m = model(n);
    for (const [width, height] of [
      [320, 500],
      [430, 820],
      [1920, 960],
      [480, 180],
    ] as const) {
      for (const [yaw, pitch] of [
        [0, Math.PI / 2],
        [-0.48, 0.8],
        [1.1, 0.3],
      ] as const) {
        const stretch = 1.5;
        const rows: [number, number, number, number][] = [[22, 125, 335, -29.5]];
        const { ox, oy, scale } = fitTier(m, { width, height, yaw, pitch, stretch, cut: 10, rows });
        assert.ok(Number.isFinite(scale) && scale > 0);

        function check(x: number, z: number, y: number) {
          const dx = (x - ox) * Math.cos(yaw) - (z - oy) * Math.sin(yaw);
          const dy =
            ((x - ox) * Math.sin(yaw) + (z - oy) * Math.cos(yaw)) * Math.sin(pitch) - y * stretch * Math.cos(pitch);
          if (Math.abs(dx * scale) > width / 2 - 31 || Math.abs(dy * scale) > height / 2 - 19)
            assert.fail('clipped point ' + [x, z, y].join());
        }

        for (let j = 0; j < m.floorCount; j += 3) check(entry(m.xyz, j), entry(m.xyz, j + 1), entry(m.xyz, j + 2));
        for (const [, x, z, y] of rows) check(x, z, y);
      }
    }
  });
  test('tier ' + n + ' fits navigation and detached 3D floors at maximum orbit zoom', () => {
    const m = model(n);
    const floors: ArrayLike<number>[] = [];
    const data = gunzipSync(readFileSync(new URL('../web/data/v0.4/overview-' + n + '.bin', import.meta.url)));
    rooms(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), n, (vertices, _, kind) => {
      if (kind === 2) floors.push(vertices);
    });
    assert.ok(floors.length);
    for (const aspect of [320 / 640, 920 / 510, 1920 / 780]) {
      for (const [yaw, pitch] of [
        [0.32, -0.82],
        [-1.5, -1.54],
        [2.34, -0.3],
      ] as const) {
        const fit = orbitFit(m, yaw, pitch, 0.7, aspect, floors);
        assert.ok(fit.distance <= 980 && fit.distance > 150);
        const tangent = Math.tan((fov * Math.PI) / 360);
        const cos = Math.cos(yaw),
          sin = Math.sin(yaw),
          c = Math.cos(pitch),
          s = Math.sin(pitch);
        function check(x: number, z: number, y: number) {
          const along = (z - fit.z) * cos - (x - fit.x) * sin;
          const horizontal = (x - fit.x) * cos + (z - fit.z) * sin;
          const vertical = along * s + (y - 0.7) * c;
          const depth = fit.distance - along * c + (y - 0.7) * s;
          if (!(
            depth > 0.25 &&
            depth < 1600 &&
            Math.abs(horizontal) < depth * aspect * tangent &&
            Math.abs(vertical) < depth * tangent
          ))
            assert.fail('clipped floor ' + [x, z, y].join());
        }
        for (let j = 0; j < m.floorCount; j += 3) check(entry(m.xyz, j), entry(m.xyz, j + 1), entry(m.xyz, j + 2));
        for (const floor of floors)
          for (let j = 0; j < floor.length; j += 3) check(entry(floor, j), entry(floor, j + 2), entry(floor, j + 1));
      }
    }
  });
  test('tier ' + n + ' has unique placements, valid faces and nonempty prop families', () => {
    const layer = furniture(n);
    const types = new Set(layer.shapes.map((s) => s[0]));
    for (const kind of ['table', 'bed', 'cabinet', 'seat', 'chest', 'bucket', 'book']) assert.ok(types.has(kind));
    assert.equal(new Set(layer.instances.map((row) => row.join())).size, layer.instances.length);
    for (const { xyz, indices } of furnitureBatches(layer)) {
      assert.ok(xyz.length && xyz.every(Number.isFinite));
      assert.ok(indices.length % 3 === 0 && indices.every((i) => i >= 0 && i < xyz.length / 3));
    }
  });
}

test('camp cupboard bodies retain their roll and fifteen parts beside the detached doors', () => {
  const { shapes, instances } = furniture(1);
  for (const [x, z] of [
    [111838, 229405],
    [111952, 227828],
  ] as const) {
    const row = instances.find((v) => v[4] === x && v[12] === z);
    assert.ok(row);
    const [name, parts] = entry(shapes, entry(row, 0));
    assert.equal(name, 'cabinet');
    assert.equal(parts.length, 15);
    assert.ok(Math.abs(entry(row, 6)) < 100);
    const [batch] = furnitureBatches({ shapes, instances: [row] });
    assert.ok(batch);
    const { xyz } = batch;
    assert.equal(xyz.length, 15 * 8 * 3);
    const heights = xyz.filter((_, i) => i % 3 === 1);
    assert.ok(Math.min(...heights) < 0.18 && Math.max(...heights) > 0.7);
  }
});

test('outer rooms on tier four have survey walls and floors past the stream cutoff', () => {
  const t = model(4);
  const outside = reliefTile(t, 128, 320, true);
  assert.ok((outside.get(0)?.length ?? 0) > 90);
  assert.ok((outside.get(2)?.length ?? 0) > 90);
  for (const v of outside.values())
    for (let i = 0; i < v.length; i += 9) {
      assert.ok(
        beyondRooms(
          (entry(v, i) + entry(v, i + 3) + entry(v, i + 6)) / 3,
          (entry(v, i + 2) + entry(v, i + 5) + entry(v, i + 8)) / 3,
        ),
      );
    }

  assert.equal(reliefTile(t, 128, 128, true).size, 0);
});
