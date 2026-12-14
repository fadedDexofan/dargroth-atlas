import assert from 'node:assert/strict';
import { afterEach, expect, test, vi } from 'vitest';
import { frameMeter, initFrameStats, probeFrame, recordFrame } from '#atlas/frame-stats';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function scene() {
  vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
  const badge = { dataset: { state: '' }, append() {}, remove() {} };
  const value = { textContent: '' };
  const page = Object.assign(new EventTarget(), {
    hidden: false,
    querySelectorAll: () => [],
    createElement(tag: string) {
      if (tag === 'canvas') return Object.assign(new EventTarget(), { after() {} });
      if (tag === 'div') return badge;
      return tag === 'strong' ? value : {};
    },
  });
  vi.stubGlobal('document', page);
  vi.stubGlobal('localStorage', { getItem: () => '1' });
  const canvas = document.createElement('canvas');
  const redraw = vi.fn();
  canvas.addEventListener('atlas-stats', redraw);
  initFrameStats('fps');

  function frame(delay: number, x: number, ready = true, drawn = true) {
    vi.advanceTimersByTime(delay);
    recordFrame(canvas, 'WebGL 2', performance.now(), [x], ready, drawn);
  }

  return { canvas, frame, page, redraw, state: () => badge.dataset.state, value };
}

test('turning during initial 3D uploads cannot leave the loading rate as the final reading', () => {
  const { frame, state, value, redraw, canvas } = scene();
  for (let i = 0; i < 6; i++) frame(200, i, false);
  frame(200, 5, false);
  expect.soft(value.textContent).toBe('… FPS');
  expect.soft(state()).toBe('loading');
  expect.soft(redraw).not.toHaveBeenCalled();

  // The final upload can release a cached frame. The probe must request real draws.
  frame(200, 5, true, false);
  expect.soft(probeFrame(canvas)).toBe(true);
  for (let i = 0; i <= 25; i++) frame(20, 5);
  expect(value.textContent).toBe('50 FPS');
  expect(state()).toBe('paused');
  expect(probeFrame(canvas)).toBe(false);
});

test('movement counts real draws while streaming, then idle paints keep the last rate', () => {
  const { frame, value, state, redraw } = scene();
  frame(0, 0);
  for (let i = 0; i <= 25; i++) frame(20, 0);
  expect(value.textContent).toBe('50 FPS');
  redraw.mockClear();
  for (let i = 1; i <= 21; i++) frame(25, i, false, i % 2 === 1);
  expect(value.textContent).toBe('20 FPS');
  expect(state()).toBe('moving');
  frame(600, 21);
  frame(600, 21, false);
  expect(state()).toBe('paused');
  expect(value.textContent).toBe('20 FPS');
  expect(redraw).not.toHaveBeenCalled();
});

test('returning to a tab hidden during a probe restarts the reading without counting the background delay', () => {
  const { frame, page, value, state, canvas, redraw } = scene();
  frame(0, 0);
  frame(20, 0);
  frame(400, 0);
  page.hidden = true;
  page.dispatchEvent(new Event('visibilitychange'));
  expect(probeFrame(canvas)).toBe(false);
  redraw.mockClear();
  frame(5000, 0);
  expect(redraw).not.toHaveBeenCalled();
  page.hidden = false;
  page.dispatchEvent(new Event('visibilitychange'));
  expect(redraw).toHaveBeenCalledOnce();
  frame(0, 0);
  for (let i = 0; i <= 15; i++) frame(40, 0);
  expect(value.textContent).toBe('25 FPS');
  expect(state()).toBe('paused');
});

test('switching back to 3D discards the map sample and waits for the new room', () => {
  const { frame, canvas, value, state } = scene();
  frame(0, 0);
  frame(20, 0);
  expect(probeFrame(canvas)).toBe(true);
  const map = document.createElement('canvas');
  for (let i = 0; i < 12; i++) {
    vi.advanceTimersByTime(50);
    recordFrame(map, 'Canvas 2D', performance.now(), [i]);
    expect(probeFrame(canvas)).toBe(false);
  }
  expect(value.textContent).toBe('20 FPS');
  expect(state()).toBe('moving');
  frame(100, 0, false);
  frame(1300, 1, false);
  expect(value.textContent).toBe('… FPS');
  expect(state()).toBe('loading');
  frame(100, 1);
  for (let i = 0; i <= 30; i++) frame(17, 1);
  expect(value.textContent).toBe('59 FPS');
  expect(state()).toBe('paused');
});

test('a turn that starts another upload cancels an unfinished first sample', () => {
  const { frame, canvas, state, value } = scene();
  frame(0, 0);
  frame(20, 1);
  frame(400, 2);
  expect(probeFrame(canvas)).toBe(true);
  frame(100, 3, false);
  expect(value.textContent).toBe('… FPS');
  expect(state()).toBe('loading');
  expect(probeFrame(canvas)).toBe(false);
  frame(200, 4);
  for (let i = 0; i <= 20; i++) frame(25, i + 5);
  expect(value.textContent).toBe('40 FPS');
  expect(state()).toBe('moving');
});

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
