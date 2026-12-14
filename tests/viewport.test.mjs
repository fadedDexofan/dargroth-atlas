import assert from 'node:assert/strict';
import { test } from 'vitest';
import { ringBounds, windowBounds, intersects, previewTransform } from '../web/src/viewport.js';

test('whole rings survive viewport clipping, including holes around the view', () => {
  const view = windowBounds(
    [
      [1, 3],
      [5, 6],
      [-2, 7],
      [3, -4],
    ],
    4,
  );
  assert.deepEqual(view, { left: -5, right: 8, top: -7, bottom: 10 });
  assert.ok(intersects(view, ringBounds([-800, -810, 1200, 1300])));
  assert.ok(intersects(view, ringBounds([800, 500, 1800, 1800])));
  assert.ok(!intersects(view, ringBounds([900, 500, 1800, 1800])));
});
test('a cached floor uses the marker transform and never uncovers a canvas edge', () => {
  const snapshot = { x: 75, y: 10, zoom: 11, pad: 64, width: 800, height: 480 };
  for (let i = -300; i < 300; i += 5) {
    const x = i,
      y = -i / 2,
      zoom = 13;
    const move = previewTransform(snapshot, x, y, zoom);
    if (!move) continue;
    assert.ok(move.x <= 0 && move.y <= 0);
    assert.ok(move.x + 928 * move.scale >= 800 && move.y + 608 * move.scale >= 480);
    assert.ok(Math.abs(move.x + (75 + 64 + 11 * 24) * move.scale - (x + zoom * 24)) < 1e-7);
  }

  assert.ok(previewTransform(snapshot, 70, 9, 11));
  assert.equal(previewTransform(snapshot, 150, 30, 11), null);
  assert.equal(previewTransform(snapshot, 70, 9, 40), null);
});
