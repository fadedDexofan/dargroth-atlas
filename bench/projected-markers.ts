import { entry } from '#atlas/entry';
// Fly/Walk: 96 poses per tier with every layer on. No DOM, GL or visibility rays.
import assert from 'node:assert/strict';
import { places, containers } from '#tests/geometry-fixture';
import { scenes, lights, poi, loot } from '#tests/marker-fixture';
import type { Pixel } from '#atlas/comparison';
import type { Marker, Query } from '#atlas/interactions';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { PerspectiveCamera, Vector3 } from '#atlas/three';
import { attachGeometry, indexInteractions, markerQuery, projectedMarkers } from '#atlas/interactions';
import { lightPoint } from '#atlas/map-layers';
import { chamber } from '#atlas/containers';
import { fov } from '#atlas/spectator';

assert(process.argv[2], 'Pass the release web directory as the first argument');
const release = resolve(process.argv[2]);
assert.notEqual(release, resolve('web'));
const reference: unknown = await import(pathToFileURL(resolve(release, 'src/interactions.js')).href);
type Queries = { markerQuery: typeof markerQuery; projectedMarkers: typeof projectedMarkers };
function queries(value: unknown): value is Queries {
  return (
    !!value &&
    typeof value === 'object' &&
    'markerQuery' in value &&
    typeof value.markerQuery === 'function' &&
    'projectedMarkers' in value &&
    typeof value.projectedMarkers === 'function'
  );
}
assert.ok(queries(reference));
const { projectedMarkers: projectRelease } = reference;
const { routes } = places();
type Pin = Marker & { step?: number; anchor?: Marker; frame?: Marker | null | undefined };
const digest = [createHash('sha256'), createHash('sha256')] as const;

for (const [tier, scene] of scenes.entries()) {
  const frames = new Map(containers(tier + 1).map((row) => [row[0], chamber(row)]));
  const rows = [
    ...entry(poi, tier),
    ...entry(loot, tier).items,
    ...scene.points,
    ...entry(lights, tier).map((r) => lightPoint(r, (x) => x)),
  ];
  const steps: Pin[] = entry(routes, tier).map(([x, z], step) => ({ x, z, y: 0, step }));
  const index = indexInteractions(scene, rows);
  const points: Pin[] = [
    ...steps,
    ...rows.map(([group, x, z, y, , , , , , id]) =>
      attachGeometry(
        { group, x, z, y, id, frame: group === 7 && typeof id === 'number' ? frames.get(id) : null },
        index,
      ),
    ),
  ];
  const old = reference.markerQuery(points);
  const query = markerQuery(points);
  const poses = Array.from({ length: 96 }, (_, i) => {
    const origin = entry(steps, i % steps.length);
    const width = i % 2 ? 390 : 1280,
      height = i % 2 ? 660 : 720;
    const camera = new PerspectiveCamera(fov, width / height, 0.045, 120);
    const fly = i % 4 < 2;
    camera.position.set(origin.x, fly ? 8 : 1.53, origin.z);
    camera.rotation.set(fly ? -0.6 : -0.12, -i * 0.47, 0, 'YXZ');
    camera.updateMatrixWorld();
    const project = (x: number, y: number, z: number): Pixel | null => {
      const p = new Vector3(x, y, z).project(camera);
      if (p.z < 0 || p.z > 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1) return null;

      return [((p.x + 1) * width) / 2, ((1 - p.y) * height) / 2];
    };

    const projectPin = (a: Pin) => {
      const target = a.frame || a.anchor;

      return target
        ? project(target.x, target.y, target.z)
        : project(a.x, a.y + (a.step != null ? 1.1 : a.group === 22 || a.group === 24 ? 0.9 : 0.48), a.z);
    };

    const args = [
      { ...origin, y: fly ? 6.47 : 0 },
      120,
      fly ? 2.8 : 70,
      false,
      entry(steps, 0),
      origin,
      null,
      null,
    ] satisfies Parameters<Query<Pin>>;

    return { args, projectPin };
  });
  const perPose: number[] = [];

  function run(candidate: boolean, record: boolean) {
    let count = 0;
    let pose = 0;
    for (const { args, projectPin } of poses) {
      const projected = (candidate ? projectedMarkers : projectRelease)(projectPin);
      const use = (candidate ? query : old)(...args, projected.accept);
      if (record) {
        const visible = query(...args).filter((point) => projectPin(point));
        assert.deepEqual([...use], visible, 'Selection differs from projecting after the query');
      }

      for (const a of use) {
        const q = projected.pixels.get(a);
        if (!q) continue;
        if (record) digest[candidate ? 1 : 0].update(JSON.stringify([points.indexOf(a), ...q]));
        count++;
      }

      if (record) {
        if (candidate) assert.equal(count, perPose[pose++]);
        else perPose.push(count);
      }
    }

    return count;
  }

  const total = run(false, true);
  assert.equal(run(true, true), total);
  assert.ok(total > 0);
  const times: [number[], number[]] = [[], []];
  for (let i = -3; i < 21; i++) {
    for (const candidate of i % 2 ? [true, false] : [false, true]) {
      const t = performance.now();
      const sum = run(candidate, false);
      const dt = performance.now() - t;
      assert.equal(sum, total);
      if (i >= 0) times[candidate ? 1 : 0].push(dt);
    }
  }

  for (const values of times) values.sort((a, b) => a - b);
  console.log({
    tier: tier + 1,
    count: points.length,
    visible: total,
    medianMs: times.map((t) => +entry(t, 10).toFixed(3)),
    p95Ms: times.map((t) => +entry(t, 19).toFixed(3)),
  });
}

const before = digest[0].digest('hex');
const after = digest[1].digest('hex');
assert.equal(before, after);
console.log('Marker order and projected pixels SHA-256', after);
