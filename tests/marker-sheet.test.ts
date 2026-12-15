import { entry } from '#atlas/entry';
import assert from 'node:assert/strict';
import { afterEach, test, vi } from 'vitest';
import { paintPoints, type Bin, type Marker } from '#atlas/interiors';

// Track the pixels a destination would sample, including when an old cell
// is reused. Text markers let us check order without a browser font engine.
function canvas() {
  let ratio = 1;
  const result: string[] = [];
  let draws = 0,
    snapshots = 0,
    dirty = false;
  const sizes: number[] = [];
  vi.stubGlobal('document', {
    createElement() {
      const pixels = new Map<string, string>();
      let cell = '';
      const surface = {
        width: 0,
        height: 0,
        pixels,
        getContext() {
          sizes.push(surface.width);
          return {
            canvas: surface,
            setTransform(_a: number, _b: number, _c: number, _d: number, x: number, y: number) {
              cell = x + '/' + y;
            },
            resetTransform() {},
            clearRect(x: number, y: number, width: number, height: number) {
              if (width === surface.width) pixels.clear();
              else pixels.delete(x + width / 2 + '/' + (y + height / 2));
            },
            beginPath() {},
            arc() {},
            fill() {},
            stroke() {},
            setLineDash() {},
            fillText(text: string) {
              assert.ok(!pixels.has(cell), 'clear the old glyph before reusing its cell');
              pixels.set(cell, text);
              draws++;
              dirty = true;
            },
          };
        },
      };
      return surface;
    },
  });
  const context = {
    getTransform: () => ({ a: ratio }),
    save() {},
    restore() {},
    drawImage(source: { pixels: Map<string, string> }, x: number, y: number, size: number) {
      if (dirty) snapshots++;
      dirty = false;
      const text = source.pixels.get(x + size / 2 + '/' + (y + size / 2));
      assert.ok(text);
      result.push(text);
    },
  } as unknown as CanvasRenderingContext2D;
  const styles = [['test', '#abcdef', '●']];
  return {
    sizes,
    draws: () => draws,
    snapshots: () => snapshots,
    paint(counts: number[], scale = 1) {
      ratio = scale;
      result.length = 0;
      const bins = counts.map((count): Bin<Marker> => ({
        x: 0,
        y: 0,
        u: 0,
        v: 0,
        connector: false,
        rows: Array.from({ length: count }, () => [0]),
      }));
      paintPoints(context, bins, styles);
      assert.deepEqual(
        result,
        counts.map((n) => (n === 1 ? '●' : String(n))),
      );
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

test('a dense frame retains the different cluster counts for the next pan', () => {
  const sheet = canvas();
  const counts = Array.from({ length: 90 }, (_, i) => i + 1);
  sheet.paint(counts);
  sheet.paint(counts.slice().reverse());
  assert.equal(sheet.draws(), counts.length);
});

test('recycled cells preserve draw order and density changes refresh the sheet', () => {
  const sheet = canvas();
  const counts = Array.from({ length: 345 }, (_, i) => i + 1);
  sheet.paint([...counts, 1, 12, 333, 333]);
  const previous = sheet.draws();
  sheet.paint([333], 1.5);
  assert.equal(sheet.draws(), previous + 1);
  assert.ok(entry(sheet.sizes, sheet.sizes.length - 1) > entry(sheet.sizes, 0));
});

test('a new cluster count cannot force a sheet snapshot for every icon', () => {
  const sheet = canvas();
  const counts = Array.from({ length: 144 }, (_, i) => i + 1);
  sheet.paint(counts);
  assert.equal(sheet.snapshots(), 1);
  // The oldest slot is still required while subsequent misses evict other cells.
  sheet.paint([1, ...counts.slice(1).map((n) => n + 144), 1]);
  assert.equal(sheet.snapshots(), 2);
});
