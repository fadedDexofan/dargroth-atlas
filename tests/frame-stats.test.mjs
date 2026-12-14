import test from 'node:test';
import assert from 'node:assert/strict';
import { frameMeter } from '../docs/src/frame-stats.js';

test('paint rate follows actual timestamps, independent of refresh rate', () => {
  for (const rate of [5, 24, 30, 60, 90, 120, 144]) {
    const sample = frameMeter();
    assert.equal(sample(0), '—');
    let reports = 0;
    for (let i = 1; i <= 2 * rate; i++) {
      const now = (i * 1000) / rate;
      const fps = sample(now);
      if (fps !== undefined) {
        assert.equal(fps, String(rate));
        reports++;
      }

      assert.equal(sample(now), undefined);
    }

    assert.ok(reports >= 3 && reports <= 4);
  }
});

test('dropped frames lower the rate, idle periods and view changes reset it', () => {
  const sample = frameMeter();
  sample(0);
  for (const ms of [16, 32, 48, 200, 300]) assert.equal(sample(ms), undefined);
  assert.equal(sample(500), '12');
  assert.equal(sample(1810), '—');
  sample(1820);
  assert.equal(sample(), '—');
  assert.equal(sample(1900), '—');
  assert.equal(sample(2400), '2');
});
