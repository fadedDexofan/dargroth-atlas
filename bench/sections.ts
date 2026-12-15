// Replay one camera neighbourhood with identical data for both renderers.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { entry } from '#atlas/entry';
import { worldRoom } from '#atlas/rooms';
import { sectionCaps } from '#atlas/sections';
import { pairOrder, record, worldManifest } from '#tests/geometry-fixture';

const site = process.argv[2];
const dense = process.argv[3] === '--dense';
assert.ok(site, 'Pass the previous release web directory');
const baseline: unknown = await import(pathToFileURL(resolve(site, 'src/sections.js')).href);
assert.ok(record(baseline) && typeof baseline.sectionCaps === 'function');
const render = [baseline.sectionCaps as typeof sectionCaps, sectionCaps] as const;
const root = new URL('../web/data/v0.4/world/', import.meta.url);
const { tiers, contacts } = worldManifest(root);
// Stress the tall library walls at the same cut as the camera probe.
// Include the full set of batches in these cells, before frustum culling.
const tier = dense ? 4 : 3;
const rooms = entry(tiers, tier - 1).flatMap(([key, x, z, , size = 16, margin = 0]) => {
  const distance = (v: number) => Math.max(0, Math.abs(v + size / 2) - size / 2);
  if (dense ? Math.hypot(x - 192, z - 336) > 32 : Math.hypot(distance(x - 94), distance(z - 139.7)) >= 41 + margin)
    return [];
  assert.match(key, /^[a-f0-9]{64}$/);
  const bytes = gunzipSync(readFileSync(new URL(key + '.bin', root)));
  const parts: Parameters<typeof sectionCaps>[0] = [];
  worldRoom(
    Uint8Array.from(bytes).buffer,
    tier,
    (xyz, indices, kind, material) => {
      if (kind === 0 || kind === 3 || kind === 4) parts.push({ xyz, faces: indices.subarray(0, material.count), kind });
    },
    contacts[key],
  );
  return [parts];
});
const orders = [rooms.flat(), rooms.slice().reverse().flat()] as const;
console.log('Rooms', rooms.length, 'batches', orders[0].length);
function digest(fn: typeof sectionCaps) {
  return orders.map((parts) => {
    const { xyz, indices } = fn(parts, 2.8);
    assert.ok(indices.length > 0);
    return createHash('sha256').update(xyz).update(indices).digest('hex');
  });
}
const release = digest(render[0]);
console.log('Release', release);
const hashes = digest(render[1]);
console.log('Current', hashes);
assert.equal(hashes[0], hashes[1]);
assert.deepEqual(hashes, release, 'Wall geometry changed relative to the release');
const times: [number[], number[]] = [[], []];
for (let i = 0; i < 36; i++) {
  const parts = entry(orders, Math.floor(i / 2) % 2);
  for (const k of pairOrder(i)) {
    const start = performance.now();
    render[k](parts, 2.8);
    if (i >= 6) times[k].push(performance.now() - start);
  }
}
for (const [i, row] of times.entries()) {
  row.sort((a, b) => a - b);
  console.log(
    i ? 'Current' : 'Release',
    'p50 / p95 ms',
    [0.5, 0.95].map((p) => entry(row, Math.ceil(p * row.length) - 1).toFixed(2)),
  );
}
