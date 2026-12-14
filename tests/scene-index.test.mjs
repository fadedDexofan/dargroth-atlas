import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../docs/src/three.js';

import { buildIndex, createTracer, clipPlanes, createScene } from '../docs/src/scene-index.js';

// Independent pre-WASM frustum reference from 0.22.1.
function inView(planes, bounds, cut) {
  if (bounds[1] > cut) return false;
  for (let i = 0; i < 24; i += 4) {
    const x = planes[i],
      y = planes[i + 1],
      z = planes[i + 2];
    const d =
      x * (x > 0 ? bounds[3] : bounds[0]) +
      y * (y > 0 ? Math.min(cut, bounds[4]) : bounds[1]) +
      z * (z > 0 ? bounds[5] : bounds[2]) +
      planes[i + 3];
    if (d < -0.001) return false;
  }

  return true;
}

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
    // Raycaster transforms and renormalizes even with identity matrices.
    // At exact contact use the original world ray, as both tracers do.
    let distance = Infinity;
    if (expected) {
      const { geometry } = expected.object;
      const at = (j) =>
        new T.Vector3().fromBufferAttribute(
          geometry.attributes.position,
          geometry.index.getX(expected.faceIndex * 3 + j),
        );
      const point = ray.ray.intersectTriangle(at(0), at(1), at(2), false, new T.Vector3());
      distance = point.distanceTo(ray.ray.origin);
      assert.equal(hit.distance, distance);
    }

    for (const threshold of [3, 10, distance, distance + 1e-10]) {
      const block = trace(meshes, ray, cut, true, threshold);
      assert.equal((block?.distance ?? Infinity) < threshold, distance < threshold);
    }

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
  const scene = createScene();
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
    mesh.geometry.computeBoundingSphere();
    scene.select([mesh], camera.position.toArray(), 4, 1000, true, false, null);
    scene.clip(new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), 4);
    assert.equal(mesh.visible, inView(planes, mesh.spatial.bounds, 4));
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

test('coplanar faces keep the first owner across batch boundaries and early box hits', () => {
  const a = fixture(21, 350),
    b = fixture(22, 2);
  for (const m of [a, b]) {
    const {
      index,
      attributes: { position },
    } = m.geometry;
    for (let i = 0; i < position.array.length; i += 9)
      position.array.set([-1, 0, -1, 1, 0, -1, 0, 0, 1], i);
    if (m === b) position.array.set([2, 4, 2, 3, 4, 2, 3, 4, 3], 9);
    m.spatial = buildIndex(position.array, index.array);
  }

  const meshes = [a, b];
  const ray = new T.Raycaster(new T.Vector3(0, 5, 0), new T.Vector3(0, -1, 0), 5, 5);
  const scene = createScene(),
    trace = createTracer(scene);
  const hit = trace(meshes, ray, 10);
  assert.equal(hit.object, a);
  assert.equal(hit.faceIndex, 0);
  a.infill = true;
  assert.equal(trace(meshes, ray, 10, true).object, b);
  assert.equal(trace(meshes, ray, -1), undefined);
  meshes.reverse();
  scene.invalidate();
  assert.equal(trace(meshes, ray, 10).object, b);
});

test('a broken tile cannot poison the next worker index', () => {
  assert.throws(
    () => buildIndex(new Float32Array(3), new Uint32Array([0, 1, 2])),
    /Invalid scene triangle/,
  );
  assert.equal(fixture(5, 4).spatial.faces.length, 4);
});
