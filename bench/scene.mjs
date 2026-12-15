// Deterministic geometry-only workload. No GL driver or network in timed regions.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const site = pathToFileURL(resolve(process.argv[2] ?? 'web') + '/');
const index = await import(new URL('src/scene-index.js', site));
const T = await import(new URL('src/three.js', site));
const { worldRoom } = await import(new URL('src/rooms.js', site));
const file = (name) => readFileSync(new URL('data/v0.4/world/' + name, site));
const { tiers } = JSON.parse(file('index.json'));

const results = createHash('sha256');

function time(fn, n = 21) {
  const samples = [];
  for (let run = 0; run < n + 3; run++) {
    const start = performance.now();
    fn();
    if (run >= 3) samples.push(performance.now() - start);
  }

  samples.sort((a, b) => a - b);

  return [0.5, 0.95, 0.99].map((q) => +samples[Math.ceil(q * n) - 1].toFixed(3));
}

function measure(tier, x, z) {
  const parts = [];
  for (const [id, u, v] of tiers[tier - 1]) {
    if (Math.abs(u - x) > 16 || Math.abs(v - z) > 16) continue;
    const { buffer, byteOffset, byteLength } = gunzipSync(file(id + '.bin'));
    worldRoom(buffer.slice(byteOffset, byteOffset + byteLength), tier, (xyz, indices, kind, extra) =>
      parts.push({ xyz, indices, extra }),
    );
  }

  const build = () => {
    for (const p of parts) p.tree = index.buildIndex(p.xyz, p.indices.subarray(0, p.extra.count));
  };

  const buildMs = time(build, 5);
  const meshes = parts.map(({ xyz, indices, extra, tree }, id) => {
    for (const a of [tree.bounds, tree.nodes, tree.faces]) results.update(a);
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.BufferAttribute(xyz, 3));
    geometry.setIndex(new T.BufferAttribute(indices, 1));
    geometry.computeBoundingSphere();
    const mesh = new T.Mesh(geometry);
    Object.assign(mesh, { spatial: tree, scenery: extra, serial: id });

    return mesh;
  });
  const scene = index.createScene();
  const trace = index.createTracer(scene);
  const camera = new T.PerspectiveCamera(68, 390 / 660, 0.045, 120),
    matrix = new T.Matrix4();
  const poses = Array.from({ length: 32 }, (_, i) => {
    const angle = i * 0.57;
    const eye = [x + 8 + 9 * Math.sin(angle), i % 2 ? 1.6 : 8, z + 8 + 9 * Math.cos(angle)];
    camera.position.set(...eye);
    camera.rotation.set(-0.6, -angle, 0, 'YXZ');
    camera.updateMatrixWorld();

    return [
      eye,
      i % 3 ? 70 : 2.8,
      i % 2 ? 23 : 37,
      !(i % 2),
      matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).clone(),
    ];
  });

  function render(record) {
    for (const [eye, cut, reach, aerial, projection] of poses) {
      const near = scene.select(meshes, eye, cut, reach, aerial, true, null);
      scene.clip(projection, cut);
      if (record)
        results.update(
          JSON.stringify(
            near.map((m) => [
              m.serial,
              m.visible,
              m.geometry.drawRange.start,
              m.geometry.drawRange.count,
              Math.round(m.range * 1e6),
            ]),
          ),
        );
    }
  }

  render(true);
  const selectMs = time(() => render(false));
  const rays = Array.from(
    { length: 256 },
    (_, i) =>
      new T.Raycaster(
        new T.Vector3(x + 8 + Math.sin(i) * 8, 1.6, z + 8 + Math.cos(i) * 8),
        new T.Vector3(i % 7 ? Math.sin(i * 4) : 0, Math.cos(i) * 0.5 - 0.3, Math.cos(i * 4)).normalize(),
        0,
        i % 4 ? 20 : 80,
      ),
  );
  for (const m of meshes) m.visible = true;
  let hits = 0;

  function cast(record) {
    for (const [i, r] of rays.entries()) {
      const hit = trace(meshes, r, i % 3 ? 70 : 1.9, Boolean(i % 2));
      if (record) {
        if (hit) hits++;
        results.update(
          JSON.stringify(hit ? [hit.object.serial, hit.faceIndex, hit.distance, ...hit.point.toArray()] : null),
        );
      }
    }
  }

  cast(true);
  assert.ok(hits > 0);
  const rayMs = time(() => cast(false));
  console.log({ tier, meshes: meshes.length, hits, buildMs, selectMs, rayMs });
}

for (const [i, [x, z]] of [
  [144, 208],
  [272, 112],
  [64, 128],
  [128, 96],
].entries())
  measure(i + 1, x, z);
console.log('Index, culling, LOD and ray SHA-256', results.digest('hex'));
