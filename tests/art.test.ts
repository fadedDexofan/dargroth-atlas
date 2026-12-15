import assert from 'node:assert/strict';
import { test } from 'vitest';
import { bundledModels, installArt, pointKeys } from '#atlas/art';
import type { Row } from '#atlas/map-layers';
import { lootPoints } from '#atlas/map-layers';

test('bundled pack selection is explicit', () => {
  const pack = { sprites: [], keys: {} };
  installArt({ ...pack, models: false });
  assert.equal(bundledModels(), false);
  // A malformed manifest can supply a string instead of a boolean.
  const invalid = { ...pack, models: false };
  Reflect.set(invalid, 'models', 'false');
  installArt(invalid);
  assert.equal(bundledModels(), false);
  installArt({ ...pack, models: true });
  assert.equal(bundledModels(), true);
  installArt(null);
});
test('ground, scene and live sprites use stable keys independent of translated labels', () => {
  const frame: Parameters<typeof lootPoints>[0] = {
    items: [[7, 1, 2, 3, 'my_key']],
    containers: [
      [1, 2, 3, 4, true, ['my_key', 'my_key']],
      [2, 2, 3, 4, false, null],
      [3, 2, 3, 4, true, []],
    ],
    creatures: [[4, 1, 2, 3, 'SpiderController']],
  };
  const spawn: Row = [22, 1, 2, 3, 'translated', 1, 1, 'SpiderController', '', 1];
  const [creature, ground, box, unknown, empty] = lootPoints(frame, [0, 0], [spawn], new Map(), (v) => v, 7);
  assert.ok(creature && ground && box && unknown && empty);
  assert.deepEqual(pointKeys(spawn), ['creature_spider_cave']);
  assert.deepEqual(pointKeys(creature), pointKeys(spawn));
  assert.deepEqual(pointKeys(ground), ['my_key']);
  assert.ok(box[10] && unknown[10] && empty[10]);
  assert.deepEqual(pointKeys(box, box[10].keys), ['my_key', 'my_key']);
  const groupOnly: Row = [7, 0, 0, 0, '', 0, 0, '', '', 0];
  groupOnly.splice(1);
  assert.deepEqual(pointKeys(groupOnly, ['my_key']), ['my_key']);
  assert.equal(unknown[10].keys, null);
  assert.deepEqual(empty[10].keys, []);
  assert.deepEqual(pointKeys(unknown, unknown[10].keys), []);
});
