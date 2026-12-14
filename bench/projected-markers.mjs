// Fly/Walk: 96 poses per tier with every layer on. No DOM, GL or visibility rays.
// Pass a previous web directory to compare with the original markerQuery.
// Otherwise compare the two sorting orders within the current implementation.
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

const reference = process.argv[2]
  ? (await import(pathToFileURL(resolve(process.argv[2], 'src/interactions.js')).href)).markerQuery
  : markerQuery;
const data = (name) =>
  JSON.parse(readFileSync(new URL('../web/data/v0.4/' + name + '.json', import.meta.url)));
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
  const old = reference(points);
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
        : project(
            a.x,
            a.y + (a.step != null ? 1.1 : a.group === 22 || a.group === 24 ? 0.9 : 0.48),
            a.z,
          );
    };

    const args = [
      { ...origin, y: fly ? 6.47 : 0 },
      120,
      fly ? 2.8 : 70,
      false,
      steps[0],
      origin,
      null,
      null,
    ];

    return { args, projectPin };
  });
  const perPose = [];

  function run(early, record) {
    let count = 0;
    let pose = 0;
    for (const { args, projectPin } of poses) {
      const projected = early ? projectedMarkers(projectPin) : null;
      const use = projected ? query(...args, projected.accept) : old(...args);
      for (const a of use) {
        const q = projected ? projected.pixels.get(a) : projectPin(a);
        if (!q) continue;
        if (record) digest[Number(early)].update(JSON.stringify([points.indexOf(a), ...q]));
        count++;
      }

      if (record) {
        if (early) assert.equal(count, perPose[pose++]);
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
    for (const early of i % 2 ? [true, false] : [false, true]) {
      const t = performance.now();
      const sum = run(early, false);
      const dt = performance.now() - t;
      assert.equal(sum, total);
      if (i >= 0) times[Number(early)].push(dt);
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
