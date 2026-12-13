import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../docs/src/three.js';

import { buildIndex, createTracer, clipPlanes, inView } from '../docs/src/scene-index.js';

function random(seed) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}

function fixture(seed, count) {
  const rng = random(seed);
  const xyz = new Float32Array(count * 9);
  for (let i = 0; i < xyz.length; i += 9) {
    const x = rng() * 24 - 12,
      y = rng() * 5,
      z = rng() * 24 - 12;
    for (let j = i; j < i + 9; j += 3) xyz.set([x + rng() * 2, y + rng(), z + rng() * 2], j);
  }

  const index = Uint32Array.from({ length: count * 3 }, (_, i) => i);
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.BufferAttribute(xyz, 3));
  geometry.setIndex(new T.BufferAttribute(index, 1));
  const mesh = new T.Mesh(geometry, new T.ShaderMaterial({ side: T.DoubleSide }));
  mesh.spatial = buildIndex(xyz, index);

  return mesh;
}

test('nearest ray hits retain owner triangle, cut and distance limits', () => {
  const meshes = [fixture(26, 3200), fixture(204, 200), fixture(11, 3)];
  const trace = createTracer();
  const rng = random(77);
  let found = 0;
  for (let i = 0; i < 300; i++) {
    const ray = new T.Raycaster(
      new T.Vector3(rng() * 22 - 11, 8, rng() * 22 - 11),
      new T.Vector3(i % 3 ? rng() - 0.5 : 0, -1, i % 2 ? rng() - 0.5 : 0).normalize(),
      0,
      i % 4 ? Infinity : rng() * 10,
    );
    const cut = i % 5 ? rng() * 6 : 70;
    const expected = ray.intersectObjects(meshes, false).find((h) => h.point.y <= cut);
    const hit = trace(meshes, ray, cut);
    assert.equal(hit?.object, expected?.object);
    assert.equal(hit?.faceIndex, expected?.faceIndex);
    if (expected) {
      assert.ok(expected.point.distanceTo(hit.point) < 1e-6);
      found++;
    }
  }

  assert.ok(found > 50);
});

test('bounding box culling preserves every in-frustum vertex as the lamp turns', () => {
  const camera = new T.PerspectiveCamera(113, 1, 0.09, 15);
  const planes = new Float64Array(24);
  const rng = random(9);
  let rejected = 0;
  for (let i = 0; i < 200; i++) {
    camera.position.set(rng() * 80 - 40, rng() * 20, rng() * 80 - 40);
    camera.rotation.set(-rng(), rng() * 6.2, 0, 'YXZ');
    camera.updateMatrixWorld();
    clipPlanes(
      planes,
      new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    const mesh = fixture(i, 10);
    const pos = mesh.geometry.getAttribute('position');
    if (!inView(planes, mesh.spatial.bounds, 4)) {
      rejected++;
      for (let j = 0; j < pos.count; j++) {
        const v = new T.Vector3().fromBufferAttribute(pos, j);
        if (v.y > 4) continue;
        v.project(camera);
        assert.ok(Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)) > 1);
      }
    }
  }

  assert.ok(rejected > 50);
});
