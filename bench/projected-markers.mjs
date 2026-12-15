// Fly/Walk: 96 poses per tier with every layer on. No DOM, GL or visibility rays.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { PerspectiveCamera, Vector3 } from '../web/src/three.js';
import { attachGeometry, markerQuery, projectedMarkers } from '../web/src/interactions.js';
import { lightPoint } from '../web/src/map-layers.js';
import { chamber } from '../web/src/containers.js';
import { fov } from '../web/src/spectator.js';

assert(process.argv[2], 'Pass the release web directory as the first argument');
const release = resolve(process.argv[2]);
assert.notEqual(release, resolve('web'));
const reference = await import(pathToFileURL(resolve(release, 'src/interactions.js')).href);
const data = (name) => JSON.parse(readFileSync(new URL('../web/data/v0.4/' + name + '.json', import.meta.url)));
const { poi, routes } = data('places');
const scenes = data('interactions');
const loot = data('interiors');
const lights = data('lights');
const digest = [createHash('sha256'), createHash('sha256')];

for (const [tier, scene] of scenes.entries()) {
  const frames = new Map(data('containers-' + (tier + 1)).map((row) => [row[0], chamber(row)]));
  const rows = [
    ...poi[tier],
    ...loot[tier].items,
    ...scene.points,
    ...lights[tier].map((r) => lightPoint(r, (x) => x)),
  ];
  const steps = routes[tier].map(([x, z], step) => ({ x, z, y: 0, step }));
  const points = [
    ...steps,
    ...rows.map(([group, x, z, y, , , , , , id]) =>
      attachGeometry({ group, x, z, y, id, frame: group === 7 ? frames.get(id) : null }, scene),
    ),
  ];
  const old = reference.markerQuery(points);
  const query = markerQuery(points);
  const poses = Array.from({ length: 96 }, (_, i) => {
    const origin = steps[i % steps.length];
    const width = i % 2 ? 390 : 1280,
      height = i % 2 ? 660 : 720;
    const camera = new PerspectiveCamera(fov, width / height, 0.045, 120);
    const fly = i % 4 < 2;
    camera.position.set(origin.x, fly ? 8 : 1.53, origin.z);
    camera.rotation.set(fly ? -0.6 : -0.12, -i * 0.47, 0, 'YXZ');
    camera.updateMatrixWorld();
    const project = (x, y, z) => {
      const p = new Vector3(x, y, z).project(camera);
      if (p.z < 0 || p.z > 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1) return null;

      return [((p.x + 1) * width) / 2, ((1 - p.y) * height) / 2];
    };

    const projectPin = (a) => {
      const target = a.frame || a.anchor;

      return target
        ? project(target.x, target.y, target.z)
        : project(a.x, a.y + (a.step != null ? 1.1 : a.group === 22 || a.group === 24 ? 0.9 : 0.48), a.z);
    };

    const args = [{ ...origin, y: fly ? 6.47 : 0 }, 120, fly ? 2.8 : 70, false, steps[0], origin, null, null];

    return { args, projectPin };
  });
  const perPose = [];

  function run(candidate, record) {
    let count = 0;
    let pose = 0;
    for (const { args, projectPin } of poses) {
      const projected = (candidate ? projectedMarkers : reference.projectedMarkers)(projectPin);
      const use = (candidate ? query : old)(...args, projected.accept);
      if (record) {
        const visible = query(...args).filter((point) => projectPin(point));
        assert.deepEqual([...use], visible, 'Selection differs from projecting after the query');
      }

      for (const a of use) {
        const q = projected.pixels.get(a);
        if (!q) continue;
        if (record) digest[Number(candidate)].update(JSON.stringify([points.indexOf(a), ...q]));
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
  const times = [[], []];
  for (let i = -3; i < 21; i++) {
    for (const candidate of i % 2 ? [true, false] : [false, true]) {
      const t = performance.now();
      const sum = run(candidate, false);
      const dt = performance.now() - t;
      assert.equal(sum, total);
      if (i >= 0) times[Number(candidate)].push(dt);
    }
  }

  for (const values of times) values.sort((a, b) => a - b);
  console.log({
    tier: tier + 1,
    count: points.length,
    visible: total,
    medianMs: times.map((t) => +t[10].toFixed(3)),
    p95Ms: times.map((t) => +t[19].toFixed(3)),
  });
}

const [before, after] = digest.map((d) => d.digest('hex'));
assert.equal(before, after);
console.log('Marker order and projected pixels SHA-256', after);
