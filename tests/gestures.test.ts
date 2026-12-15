import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { beforeEach, test } from 'vitest';
import { $, atlasState as view, info } from '#tests/fixtures/gestures';
import type { Pixel } from '#atlas/comparison';

// Use the real map projection and both toolbar callbacks, without loading the game data.
const stubs = new Set(['./ui.js', './language.js', './catalog.js', './route.js', './markers.js', './storage.js']);
const hooks = registerHooks({
  resolve(name, ctx, next) {
    if (stubs.has(name)) return { shortCircuit: true, url: import.meta.resolve('#tests/fixtures/gestures') };
    return next(name, ctx);
  },
});
const { initGestures } = await import('#atlas/gestures');
const { world, project } = await import('#atlas/map');
hooks.deregister();
initGestures();

const initial = { ...view };
beforeEach(() => {
  Object.assign(view, initial);
  info.hidden = true;
  info.point = null;
});

const center: Pixel = [view.width / 2, view.height / 2];
const chest: Pixel = [125, 61];
const cases: [string, boolean, Pixel | null, Pixel][] = [
  ['visible chest above a card', false, chest, chest],
  ['closed card', true, chest, center],
  ['no selection', false, null, center],
  ['selection beyond the left edge', false, [-1, 55], center],
  ['selection beyond the right edge', false, [view.width + 1, 80], center],
  ['selection above the viewport', false, [45, -1], center],
  ['selection below the viewport', false, [95, view.height + 1], center],
];
test.each(cases)('rotation and north reset preserve the anchor with %s', (_, hidden, point, anchor) => {
  info.hidden = hidden;
  info.point = point;
  const location = world(...anchor);
  const zoom = view.zoom;
  for (const [id, angle] of [
    ['rotate', Math.PI / 4],
    ['center', 0],
  ] as const) {
    $(id).click();
    assert.equal(view.angle, angle);
    assert.equal(view.zoom, zoom);
    const [x, y] = project(...location);
    assert.ok(Math.hypot(x - anchor[0], y - anchor[1]) < 1e-6);
  }
});

test('rotating a full tier keeps all corners visible and north restores the original scale', () => {
  $('all').click();
  const zoom = view.zoom;
  $('rotate').click();
  assert.equal(view.angle, Math.PI / 4);
  for (const u of [0, 80]) {
    for (const v of [0, 40]) {
      const [x, y] = project(u, v);
      assert.ok(x >= 0 && x <= view.width && y >= 0 && y <= view.height);
    }
  }
  $('center').click();
  assert.equal(view.angle, 0);
  assert.equal(view.zoom, zoom);
  assert.equal(view.fitMode, 1);
});
