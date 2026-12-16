import { worldManifest } from '#tests/geometry-fixture';
import { entry } from '#atlas/entry';
import { buildIndex } from '#atlas/scene-index';
import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { sectionCaps } from '#atlas/sections';
import { worldRoom } from '#atlas/rooms';
import { createRoomLoader } from '#atlas/room-worker';
import { readFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { worldFile } from '#atlas/world';

function tile() {
  const b = new ArrayBuffer(8 + 44 + 40 + 18);
  const d = new DataView(b);
  d.setUint32(0, 0x41545731);
  d.setUint32(4, 3, true);
  d.setUint16(8, 410, true);
  d.setUint8(10, 2);
  d.setUint8(11, 1);
  [4, 6, 3].forEach((n, i) => d.setUint32(12 + 4 * i, n, true));
  [10, -1, 23, 0, 1, 0.5, 0.25].forEach((n, i) => d.setFloat32(24 + 4 * i, n, true));
  new Int16Array(b, 52, 20).set([0, 0, 0, 0, 0, 2, 0, 0, 4, 0, 0, 0, -2, 0, -4, 2, 0, -2, 4, -4]);
  new Uint16Array(b, 92).set([0, 1, 2, 2, 1, 3, 0, 1, 3]);

  return b;
}

test('Live world restores Unity coordinates and UVs, indexing only full geometry for picking', async () => {
  const loader = createRoomLoader(3, new AbortController().signal);
  const [p] = await loader.decode(Uint8Array.from(gzipSync(new Uint8Array(tile()))).buffer);
  assert.ok(p);
  assert.deepEqual([p.kind, p.surface, p.small, p.count, p.lod], [2, 410, 1, 6, 3]);
  assert.deepEqual([...p.xyz], [10, -1, 23, 11, -1, 23, 10, -1, 22, 11, -1, 22]);
  assert.ok(p.st);
  assert.deepEqual([...p.st], [0, 1, 1, 1, 0, 0, 1, 0]);
  assert.deepEqual(Array.from(p.indices.subarray(p.count)), [0, 1, 3]);
  assert.equal(p.spatial.faces.length, 2);
});

test('Live world rejects wrong tiers, truncated data and invalid detail indices', async () => {
  const reject = () => assert.fail('published a corrupt batch');
  assert.throws(() => worldRoom(tile(), 4, reject), /Invalid world tile/);
  assert.throws(() => worldRoom(tile().slice(0, -1), 3, reject), /Invalid world batch/);
  const b = tile(),
    d = new DataView(b);
  d.setUint16(108, 4, true);
  assert.throws(() => worldRoom(b, 3, reject), /Invalid world index/);
  d.setFloat32(44, NaN, true);
  assert.throws(() => worldRoom(b, 3, reject), /Invalid world batch/);
  await assert.rejects(worldFile('../state'), /Invalid world file/);
});

test('published world uses the project path, with no companion files or credentials', async (t) => {
  const { installArt } = await import('#atlas/art');
  const { readWorld } = await import('#atlas/world');
  t.onTestFinished(() => {
    installArt(null);
    vi.unstubAllGlobals();
  });
  vi.stubGlobal('location', { origin: 'https://example.org' });
  const key = 'a'.repeat(64);
  const requests: [string, HeadersInit | undefined][] = [];
  const signals: (AbortSignal | null | undefined)[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, options) => {
    assert.ok(options);
    assert.ok(url instanceof URL);
    requests.push([url.href, options.headers]);
    signals.push(options.signal);

    return Response.json({ version: 1, tiers: [[[key, 16, 32, 245, 16, 2]]], surfaces: {} });
  });
  installArt({ sprites: [], keys: {}, models: true });
  assert.equal(await readWorld(1), null);
  assert.equal(requests.length, 0);
  installArt({ sprites: [], keys: {}, models: true, world: true });
  const world = await readWorld(1);
  assert.ok(world);
  assert.ok(world.web);
  const { signal } = new AbortController();
  await worldFile(entry(world.tiles, 0)[0], signal);
  await worldFile(key, undefined, true);
  assert.deepEqual(signals, [null, signal, null]);
  const base = new URL('../web/data/v0.4/', import.meta.url);
  assert.deepEqual(
    requests,
    ['world/index.json', 'world/' + key + '.bin', 'art/' + key + '.bin'].map((name) => [
      String(new URL(name, base)),
      undefined,
    ]),
  );
});

test('the adjoining rooms in the Deep Forge give identical wall tops when they load in reverse', () => {
  const root = new URL('../web/data/v0.4/world/', import.meta.url);
  const { tiers, contacts } = worldManifest(root);
  const rooms = entry(tiers, 2).filter(([, x, z]) => x === 80 && (z === 128 || z === 144));
  assert.equal(rooms.length, 2);
  const batches = rooms.map(([key]) => {
    const bytes = gunzipSync(readFileSync(new URL(key + '.bin', root)));
    const parts: Parameters<typeof sectionCaps>[0] = [];
    worldRoom(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      3,
      (xyz, indices, kind, { count }) => {
        if (kind === 0 || kind === 3 || kind === 4) parts.push({ xyz, faces: indices.subarray(0, count), kind });
      },
      contacts[key],
    );
    assert.ok(parts.length);
    return parts;
  });
  const forward = sectionCaps(batches.flat(), 2.8);
  const reverse = sectionCaps(batches.reverse().flat(), 2.8);
  assert.ok(forward.indices.length > 0);
  assert.equal(forward.indices.length, reverse.indices.length);
  assert.deepEqual(forward, reverse);
});

test('static scenery excludes gear attached to hidden character rigs', () => {
  const root = new URL('../web/data/v0.4/world/', import.meta.url);
  const { tiers } = worldManifest(root);
  // Audited 0.4 material slots for ghost gear, player backpack, quiver and bolts.
  // Check only the former rig locations. Other uses of these materials are valid.
  const rigSurfaces = new Set([188, 146, 147, 45]);
  const locations = [
    ['112,176', '112,192', '128,176', '128,192', '128,208', '48,240', '256,96'],
    ['32,208', '64,0'],
    ['48,128', '256,16'],
    ['144,160', '288,64'],
  ];
  for (const [tier, cells] of locations.entries()) {
    const remaining = new Set(cells);
    for (const [key, x, z] of entry(tiers, tier)) {
      if (!remaining.delete([x, z].join())) continue;
      const bytes = gunzipSync(readFileSync(new URL(key + '.bin', root)));
      let triangles = 0;
      worldRoom(
        bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
        tier + 1,
        (_xyz, _indices, _kind, { surface, count }) => {
          assert.ok(!rigSurfaces.has(surface), 'floating gear at ' + [tier + 1, x, z]);
          triangles += count / 3;
        },
      );
      assert.ok(triangles > 0);
    }

    assert.equal(remaining.size, 0);
  }
});

test('room loading seats loose models on the nearest surface before building the scene index', async () => {
  const root = new URL('../web/data/v0.4/world/', import.meta.url);
  const { tiers, contacts } = worldManifest(root);
  const loader = createRoomLoader(1, new AbortController().signal);
  // Two pickups beside omitted bodies. The second is supported by a dish.
  for (const [id, expected] of [
    [205523, 0],
    [208541, 0.099],
  ] as const) {
    const contact = Object.entries(contacts).find(([, items]) => items.some((r) => r[5] === id));
    assert.ok(contact);
    const [key, rows] = contact;
    assert.ok(entry(tiers, 0).some(([hash]) => hash === key));
    const compressed = readFileSync(new URL(key + '.bin', root));
    const before = await loader.decode(Uint8Array.from(compressed).buffer);
    const after = await loader.decode(Uint8Array.from(compressed).buffer, rows);
    const edit = rows.find((r) => r[5] === id);
    assert.ok(edit);
    const [offset, start, count, mat, mm] = edit;
    const raw = gunzipSync(compressed);
    let index = 0;
    for (let pos = 8; pos < offset; index++)
      pos += 44 + 10 * raw.readUInt32LE(pos + 4) + 2 * (raw.readUInt32LE(pos + 8) + raw.readUInt32LE(pos + 12));
    const mesh = entry(after, index);
    const original = entry(before, index);
    assert.equal(mesh.surface, mat);
    let min = Infinity;
    for (let v = 3 * start; v < 3 * (start + count); v += 3) {
      assert.equal(mesh.xyz[v], original.xyz[v]);
      assert.equal(mesh.xyz[v + 2], original.xyz[v + 2]);
      const y = entry(mesh.xyz, v + 1);
      assert.ok(Math.abs(entry(original.xyz, v + 1) - y - mm / 1000) < 0.00001);
      min = Math.min(min, y);
    }

    assert.ok(Math.abs(min - expected) < 0.001);
    assert.deepEqual(mesh.indices, original.indices);
    assert.deepEqual(mesh.spatial, buildIndex(mesh.xyz, mesh.indices.subarray(0, mesh.count)));
  }
});

test('contact ranges cannot spill into another object or shift it twice', () => {
  const row = [8, 0, 2, 410, 90, 17];
  for (const edits of [
    [row, row],
    [[8, 0, 5, 410, 90]],
    [[8, 0, 2, 409, 90]],
    [[9, 0, 2, 410, 90]],
    [[8, 0, 2, 410, 8000]],
  ])
    assert.throws(() => worldRoom(tile(), 3, () => {}, edits), /model contact/);
});

test('untextured scenery uses the material finish without changing ATW1 geometry', async (t) => {
  const { readWorld } = await import('#atlas/world');
  const root = new URL('../web/data/v0.4/world/', import.meta.url);
  const manifest = readFileSync(new URL('index.json', root));
  vi.stubGlobal('location', { origin: 'http://127.0.0.1:19747' });
  vi.stubGlobal('fetch', async () => new Response(manifest));
  t.onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  const world = await readWorld(2);
  assert.ok(world?.fallbacks);
  // MAT_SpiderWeb, Ladder_TileMetal, Bench_TileBronza, TableDistiller_TileStone, Bench_Stone_TileStoneFloor.
  for (const [id, kind] of [
    [88, 8],
    [331, 5],
    [667, 11],
    [362, 0],
    [580, 2],
  ] as const) {
    assert.equal(world.surfaces[id], undefined);
    assert.equal(world.fallbacks[id], kind);
  }
  const tile = world.tiles.find(([, x, z]) => x === 48 && z === 64);
  assert.ok(tile);
  const bytes = gunzipSync(readFileSync(new URL(tile[0] + '.bin', root)));
  const original = new Set<number>();
  worldRoom(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    2,
    (_xyz, _indices, kind, { surface }) => {
      if (surface === 88) original.add(kind);
    },
  );
  assert.deepEqual([...original], [6]);
});

test('reject invalid fallback shaders and overrides for textured materials', async (t) => {
  const { readWorld } = await import('#atlas/world');
  vi.stubGlobal('location', { origin: 'http://127.0.0.1:19747' });
  const key = 'a'.repeat(64);
  const manifest = { version: 1, tiers: [[[key, 16, 32, 245, 16, 2]]], surfaces: { 7: [key, null, [1, 1, 0, 0], 0] } };
  let fallbacks: unknown;
  vi.stubGlobal('fetch', async () => Response.json({ ...manifest, fallbacks }));
  t.onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  for (fallbacks of [null, [], { 83: '8' }, { 83: 3.5 }, { 83: 13 }, { 83: -1 }, { 7: 8 }, { '01': 8 }, { 65535: 8 }]) {
    await assert.rejects(readWorld(1), /Invalid world manifest/);
  }
});

test('only an explicit tier I Collider room flag replaces the survey fallback', async (t) => {
  const { readWorld } = await import('#atlas/world');
  vi.stubGlobal('location', { origin: 'http://127.0.0.1:19747' });
  const tiles = [['a'.repeat(64), 32, 16, 245, 16, 2]];
  let colliderRoom: unknown;
  vi.stubGlobal('fetch', async () => Response.json({ version: 1, tiers: [tiles, tiles], surfaces: {}, colliderRoom }));
  t.onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  for (colliderRoom of [undefined, false, true]) {
    assert.equal((await readWorld(1))?.colliderRoom, colliderRoom === true);
    assert.equal((await readWorld(2))?.colliderRoom, false);
  }
  for (colliderRoom of [null, 0, 1, 'true', {}, []]) await assert.rejects(readWorld(1), /Invalid world manifest/);
});
