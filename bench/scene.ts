import { entry } from '#atlas/entry';
// Deterministic geometry-only workload. No GL driver or network in timed regions.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

import { record } from '#tests/geometry-fixture';
import type { Caster, RoomMesh } from '#atlas/scene-index';
import type { Material } from '#atlas/rooms';
import type * as sceneModule from '#atlas/scene-index';
import type * as threeModule from '#atlas/three';
import type * as roomsModule from '#atlas/rooms';

type SceneIndex = typeof sceneModule;
type Three = typeof threeModule;
type Rooms = typeof roomsModule;
type Part = {
  xyz: Float32Array;
  indices: Uint16Array;
  extra: Material;
  tree?: ReturnType<SceneIndex['buildIndex']>;
};

function api(source: unknown, names: readonly string[]) {
  return record(source) && names.every((name) => typeof source[name] === 'function');
}

function engine(value: unknown): value is Pick<SceneIndex, 'createScene' | 'createTracer' | 'buildIndex'> {
  return api(value, ['createScene', 'createTracer', 'buildIndex']);
}

const components = [
  'BufferGeometry',
  'BufferAttribute',
  'Mesh',
  'PerspectiveCamera',
  'Matrix4',
  'Raycaster',
  'Vector3',
] as const;
function three(value: unknown): value is Pick<Three, (typeof components)[number]> {
  return api(value, components);
}

function decoder(value: unknown): value is Pick<Rooms, 'worldRoom'> {
  return api(value, ['worldRoom']);
}

function tiles(value: unknown): value is [string, number, number, ...unknown[]][] {
  return (
    Array.isArray(value) &&
    value.every(
      (row: unknown) =>
        Array.isArray(row) && typeof row[0] === 'string' && Number.isFinite(row[1]) && Number.isFinite(row[2]),
    )
  );
}

function room(value: InstanceType<Three['Mesh']>): value is RoomMesh {
  return value.geometry.index?.array instanceof Uint16Array && value.geometry.boundingSphere !== null;
}

const site = pathToFileURL(resolve(process.argv[2] ?? 'web') + '/');
const load = async (name: string): Promise<unknown> => import(new URL('src/' + name + '.js', site).href);
const modules = { index: await load('scene-index'), three: await load('three'), rooms: await load('rooms') };
assert.ok(engine(modules.index) && three(modules.three) && decoder(modules.rooms));
const index = modules.index;
const T = modules.three;
const rooms = modules.rooms;
const file = (name: string) => readFileSync(new URL('data/v0.4/world/' + name, site));
const world: unknown = JSON.parse(file('index.json').toString('utf8'));
assert.ok(record(world) && Array.isArray(world.tiers) && world.tiers.length === 4 && world.tiers.every(tiles));
const tiers = world.tiers;

const results = createHash('sha256');

function time(fn: () => void, n = 21) {
  const samples: number[] = [];
  for (let run = 0; run < n + 3; run++) {
    const start = performance.now();
    fn();
    if (run >= 3) samples.push(performance.now() - start);
  }

  samples.sort((a, b) => a - b);

  return [0.5, 0.95, 0.99].map((q) => +entry(samples, Math.ceil(q * n) - 1).toFixed(3));
}

function measure(tier: number, x: number, z: number) {
  const parts: Part[] = [];
  for (const [id, u, v] of entry(tiers, tier - 1)) {
    if (Math.abs(u - x) > 16 || Math.abs(v - z) > 16) continue;
    const { buffer, byteOffset, byteLength } = gunzipSync(file(id + '.bin'));
    rooms.worldRoom(buffer.slice(byteOffset, byteOffset + byteLength), tier, (xyz, indices, _kind, extra) =>
      parts.push({ xyz, indices, extra }),
    );
  }

  const build = () => {
    for (const p of parts) p.tree = index.buildIndex(p.xyz, p.indices.subarray(0, p.extra.count));
  };

  const buildMs = time(build, 5);
  const ids = new Map<RoomMesh, number>();
  const meshes = parts.map(({ xyz, indices, extra, tree }, id) => {
    assert.ok(tree);
    for (const a of [tree.bounds, tree.nodes, tree.faces]) results.update(a);
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.BufferAttribute(xyz, 3));
    geometry.setIndex(new T.BufferAttribute(indices, 1));
    geometry.computeBoundingSphere();
    const mesh = new T.Mesh(geometry);
    assert.ok(room(mesh));
    Object.assign(mesh, { spatial: tree, scenery: extra });
    ids.set(mesh, id);

    return mesh;
  });
  const scene = index.createScene();
  const trace = index.createTracer(scene);
  const camera = new T.PerspectiveCamera(68, 390 / 660, 0.045, 120),
    matrix = new T.Matrix4();
  const poses = Array.from({ length: 32 }, (_, i) => {
    const angle = i * 0.57;
    const eye: [number, number, number] = [x + 8 + 9 * Math.sin(angle), i % 2 ? 1.6 : 8, z + 8 + 9 * Math.cos(angle)];
    camera.position.set(...eye);
    camera.rotation.set(-0.6, -angle, 0, 'YXZ');
    camera.updateMatrixWorld();

    return [
      eye,
      i % 3 ? 70 : 2.8,
      i % 2 ? 23 : 37,
      !(i % 2),
      matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).clone(),
    ] as const;
  });

  function render(record: boolean) {
    for (const [eye, cut, reach, aerial, projection] of poses) {
      const near = scene.select(meshes, eye, cut, reach, aerial, true, null);
      scene.clip(projection, cut);
      if (record)
        results.update(
          JSON.stringify(
            near.map((m) => [
              ids.get(m),
              m.visible,
              m.geometry.drawRange.start,
              m.geometry.drawRange.count,
              Math.round(Number(m.range) * 1e6),
            ]),
          ),
        );
    }
  }

  render(true);
  const selectMs = time(() => render(false));
  function caster(ray: InstanceType<Three['Raycaster']>): Caster {
    return {
      ray: ray.ray,
      near: ray.near,
      far: ray.far,
      intersectObject(mesh) {
        return ray.intersectObject(mesh, false).map(({ object, faceIndex, distance, point }) => {
          assert.ok(object === mesh && faceIndex != null);
          return { object: mesh, faceIndex, distance, point };
        });
      },
    };
  }

  const rays = Array.from({ length: 256 }, (_, i) =>
    caster(
      new T.Raycaster(
        new T.Vector3(x + 8 + Math.sin(i) * 8, 1.6, z + 8 + Math.cos(i) * 8),
        new T.Vector3(i % 7 ? Math.sin(i * 4) : 0, Math.cos(i) * 0.5 - 0.3, Math.cos(i * 4)).normalize(),
        0,
        i % 4 ? 20 : 80,
      ),
    ),
  );
  for (const m of meshes) m.visible = true;
  let hits = 0;

  function cast(record: boolean) {
    for (const [i, r] of rays.entries()) {
      const hit = trace(meshes, r, i % 3 ? 70 : 1.9, Boolean(i % 2));
      if (record) {
        if (hit) hits++;
        results.update(
          JSON.stringify(hit ? [ids.get(hit.object), hit.faceIndex, hit.distance, ...hit.point.toArray()] : null),
        );
      }
    }
  }

  cast(true);
  assert.ok(hits > 0);
  const rayMs = time(() => cast(false));
  console.log({ tier, meshes: meshes.length, hits, buildMs, selectMs, rayMs });
}

const centres = [
  [144, 208],
  [272, 112],
  [64, 128],
  [128, 96],
] as const;
for (const [i, [x, z]] of centres.entries()) measure(i + 1, x, z);
console.log('Index, culling, LOD and ray SHA-256', results.digest('hex'));
