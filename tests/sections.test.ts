import { entry } from '#atlas/entry';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { sectionCaps } from '#atlas/sections';
import { miniTarget } from '#atlas/spectator';

function face(x: number, X: number, z: number, angle: number, kind = 0) {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const point = (u: number, y: number) => [u * c - z * s, y, z * c + u * s];

  return {
    xyz: [...point(x, 0), ...point(X, 0), ...point(x, 4), ...point(X, 4)],
    faces: [0, 1, 2, 2, 3, 1],
    kind,
  };
}

function covered({ xyz, indices }: ReturnType<typeof sectionCaps>, x: number, z: number) {
  for (let j = 0; j < indices.length; j += 3) {
    const edges = [0, 1, 2].map((k) => {
      const a = entry(indices, j + k) * 3,
        b = entry(indices, j + ((k + 1) % 3)) * 3;

      return (
        (x - entry(xyz, a)) * (entry(xyz, b + 2) - entry(xyz, a + 2)) -
        (z - entry(xyz, a + 2)) * (entry(xyz, b) - entry(xyz, a))
      );
    });
    if (edges.every((v) => v >= -1e-6) || edges.every((v) => v <= 1e-6)) return true;
  }

  return false;
}

test('wall tops meet across batches, keep the opening and respect the chosen height', () => {
  for (const angle of [0, 0.37, Math.PI / 4, 1.31, Math.PI / 2, 2.5]) {
    const parts = [face(-2, 2, 0, angle), face(2, -2, 0.5, angle), face(3, 5, 0, angle), face(5, 3, 0.5, angle)];
    for (const y of [0.25, 1.1, 2.15, 2.8, 3.75]) {
      const caps = sectionCaps(parts, y);
      const at = (x: number, z: number) =>
        covered(caps, x * Math.cos(angle) - z * Math.sin(angle), x * Math.sin(angle) + z * Math.cos(angle));
      assert.ok(caps.xyz.every((n, i) => Number.isFinite(n) && (i % 3 !== 1 || Math.abs(n - y) < 1e-6)));
      assert.ok(caps.indices.every((i) => i * 3 < caps.xyz.length));
      for (const x of [-1.8, -0.1, 1.76, 3.1, 4.2]) assert.ok(at(x, 0.25), [angle, y, x].join());
      assert.equal(at(2.5, 0.25), false);
      assert.equal(at(1, -1), false);
    }

    assert.equal(sectionCaps(parts, 6).indices.length, 0);
  }
});
test('parallel walls across a corridor, floors and plinths do not become a roof', () => {
  const part = [face(-2, 2, 0, 0), face(-2, 2, 1.45, 0), face(-2, 2, 0.35, 0, 2)];
  const caps = sectionCaps(part, 2);
  assert.ok(!covered(caps, 0.1, 0.35) && !covered(caps, 0, 0.7));
  const pillar = sectionCaps([face(-1, 1, 0, 0, 3), face(-1, 1, 0.9, 0, 3)], 1.8);
  assert.ok(covered(pillar, 0.1, 0.49));
});
test('the north-up mini-map covers 25 metres at every screen size', () => {
  const start: [number, number, number] = [50, -2, 23];
  assert.deepEqual(miniTarget(start, 0.5, 0.5), { x: 50, y: -2, z: 23 });
  assert.deepEqual(miniTarget(start, 0.25, 0.25), { x: 43.75, y: -2, z: 16.75 });
  assert.deepEqual(miniTarget(start, 1, 0.5), { x: 62.5, y: -2, z: 23 });
  assert.equal(miniTarget(start, 0.95, 0.95), null);
});

test('the same walls produce the same cut regardless of room download order', () => {
  const outer = face(-2, 2, 0, 0);
  const inner = face(-2, 2, 0.45, 0.09);
  const corner = face(-2, 2, 0.4, Math.PI / 2, 3);
  const trim = { ...outer, faces: [0, 1, 2] };
  const alternate = { ...outer, faces: [0, 2, 1] };
  const walls = [outer, inner, corner, trim, alternate, { ...trim }];
  const original = walls.slice();
  for (const height of [0.25, 1.75, 2.8]) {
    const expected = sectionCaps(walls, height);
    assert.ok(covered(expected, 0, 0.2));
    assert.ok(!covered(expected, 0, 0.9));
    for (let shift = 0; shift < walls.length; shift++) {
      const order = walls.slice(shift).concat(walls.slice(0, shift)).reverse();
      assert.deepEqual(sectionCaps(order, height), expected);
    }
  }
  assert.deepEqual(walls, original);
});

test('wall pairs crossing cell boundaries keep the same width limits on both axes', () => {
  for (const [kind, width] of [
    [0, 0.69],
    [3, 1.13],
    [4, 0.52],
  ] as const) {
    for (const offset of [-2, 0, 2]) {
      for (const angle of [0, Math.PI / 2, Math.PI / 4]) {
        const x = -offset * Math.sin(angle),
          z = offset * Math.cos(angle);
        for (const delta of [-0.001, 0.001]) {
          const gap = (width + delta) / 2;
          const a = face(-3, 3, offset - gap, angle, kind),
            b = face(3, -3, offset + gap, angle, kind);
          assert.equal(covered(sectionCaps([a, b], 2), x, z), delta < 0);
        }
      }
    }
  }
});

test('dense neighbouring wall faces bridge each overlap once in a large section', () => {
  // Each face cuts into two 1 m segments. All pairs are within reach, so
  // each half has 64 lips and (64 * 63) / 2 distinct bridges.
  const walls = Array.from({ length: 64 }, (_, i) => face(-1, 1, i / 128, 0, 4));
  const { xyz, indices } = sectionCaps(walls, 2);
  assert.equal(xyz.length, 64 * 65 * 12);
  assert.equal(indices.length, 64 * 65 * 6);
  const bridges = new Set<string>();
  for (let i = 0; i < indices.length; i += 6) {
    const vertex = (i / 6) * 4;
    assert.deepEqual([...indices.subarray(i, i + 6)], [vertex, vertex + 1, vertex + 2, vertex, vertex + 2, vertex + 3]);
    const offset = vertex * 3;
    const left = Math.min(entry(xyz, offset), entry(xyz, offset + 3));
    const z = entry(xyz, offset + 2) * 128,
      other = entry(xyz, offset + 8) * 128;
    // The thin single-face lips are offset by 0.035 m, off the fixture grid.
    if (Number.isInteger(z) && Number.isInteger(other)) bridges.add([left, z, other].join());
  }
  assert.equal(bridges.size, 64 * 63);
  for (let i = 1; i < 64; i++)
    for (let j = 0; j < i; j++) for (const left of [-1, 0]) assert.ok(bridges.has([left, i, j].join()));
});
