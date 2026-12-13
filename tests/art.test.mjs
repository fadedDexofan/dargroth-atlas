import assert from 'node:assert/strict';
import test from 'node:test';
import { bundledModels, installArt, pointKeys } from '../docs/src/art.js';
import { lootPoints } from '../docs/src/map-layers.js';

test('bundled pack selection is explicit', () => {
  installArt({ models: false });
  assert.equal(bundledModels(), false);
  installArt({ models: 'false' });
  assert.equal(bundledModels(), false);
  installArt({ models: true });
  assert.equal(bundledModels(), true);
  installArt(null);
});
test('ground, scene and live sprites use stable keys independent of translated labels', () => {
  const frame = {
    items: [[7, 1, 2, 3, 'my_key']],
    containers: [
      [1, 2, 3, 4, true, ['my_key', 'my_key']],
      [2, 2, 3, 4, false, null],
      [3, 2, 3, 4, true, []],
    ],
    creatures: [[4, 1, 2, 3, 'SpiderController']],
  };
  const spawn = [22, 1, 2, 3, 'translated', 1, 1, 'SpiderController'];
  const [creature, ground, box, unknown, empty] = lootPoints(
    frame,
    [0, 0],
    [spawn],
    new Map(),
    (v) => v,
    7,
  );
  assert.deepEqual(pointKeys(spawn), ['creature_spider_cave']);
  assert.deepEqual(pointKeys(creature), pointKeys(spawn));
  assert.deepEqual(pointKeys(ground), ['my_key']);
  assert.deepEqual(pointKeys(box, box[10].keys), ['my_key', 'my_key']);
  assert.deepEqual(pointKeys([7], ['my_key']), ['my_key']);
  assert.equal(unknown[10].keys, null);
  assert.deepEqual(empty[10].keys, []);
  assert.deepEqual(pointKeys(unknown, unknown[10].keys), []);
});
