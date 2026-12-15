import { entry, required } from './entry.js';
import { isMatrix, type Matrix } from './containers.js';
import { buildIndex, meshSphere } from './scene-index.js';
import { bundledModels } from './art.js';

// Only the bundled edition can fetch art from a non-loopback origin.
type Pack = {
  version: number;
  tier: number;
  meshes: [string, string, string][];
  instances: [number, number, number, number[], number[], number?, number[]?][];
  images: string[];
  // Detail maps are keyed by base texture index. Bundles omit absent entries.
  details?: Partial<Record<number, string | null>>;
  furniture: number[][];
};
type Geometry = { xyz: Float32Array; st: Float32Array; indices: Uint32Array; n: number };
type UV = [number, number, number, number];
type Part = { owner: number; geometry: Geometry; m: Matrix; uv: UV };
type Cell = { texture: number; kind: number; parts: Part[]; vertices: number; elements: number };

function numbers(value: unknown): value is number[] {
  return Array.isArray(value) && value.every(Number.isFinite);
}

function isUV(values: number[]): values is UV {
  return values.length === 4 && values.every(Number.isFinite);
}

function validPack(value: unknown): value is Pack {
  if (typeof value !== 'object' || value === null) return false;
  return (
    'version' in value &&
    value.version === 1 &&
    'tier' in value &&
    Number.isInteger(value.tier) &&
    'images' in value &&
    Array.isArray(value.images) &&
    value.images.every((id: unknown) => typeof id === 'string') &&
    (!('details' in value) ||
      (typeof value.details === 'object' &&
        value.details !== null &&
        Object.values(value.details).every((id: unknown) => id === null || typeof id === 'string'))) &&
    'furniture' in value &&
    Array.isArray(value.furniture) &&
    value.furniture.every(numbers) &&
    'meshes' in value &&
    Array.isArray(value.meshes) &&
    value.meshes.every(
      (mesh: unknown) => Array.isArray(mesh) && mesh.length === 3 && mesh.every((s: unknown) => typeof s === 'string'),
    ) &&
    'instances' in value &&
    Array.isArray(value.instances) &&
    value.instances.every(
      (row: unknown) =>
        Array.isArray(row) &&
        row.length >= 5 &&
        row.length <= 7 &&
        Number.isInteger(row[0]) &&
        Number.isInteger(row[1]) &&
        Number.isInteger(row[2]) &&
        numbers(row[3]) &&
        numbers(row[4]) &&
        (row.length < 6 || Number.isInteger(row[5])) &&
        (row.length < 7 || numbers(row[6])),
    )
  );
}

function decode<T>(text: string, Type: new (buffer: ArrayBuffer) => T): T {
  // Modern browsers decode directly into a fresh array. Older WebViews and
  // Node 22 still need the string path for the same bundled meshes.
  const bytesType: Uint8ArrayConstructor & { fromBase64?(text: string): Uint8Array<ArrayBuffer> } = Uint8Array;
  if (bytesType.fromBase64) return new Type(bytesType.fromBase64(text).buffer);
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);

  return new Type(bytes.buffer);
}

function finite(values: Float32Array) {
  for (let i = 0; i < values.length; i++) if (!Number.isFinite(values[i])) return false;
  return true;
}

function validIndices(indices: Uint32Array, n: number) {
  for (let i = 0; i < indices.length; i++) if (required(indices[i]) >= n) return false;
  return true;
}

export function localBatches(pack: Pack, tier: number, containers: ReadonlySet<number>) {
  if (pack.version !== 1 || pack.tier !== tier) throw Error('Unexpected model pack');
  const ids = containers;

  const cells: Map<string, Cell> = new Map(),
    shapes: Map<number, Geometry> = new Map(),
    found: Set<number> = new Set();
  for (const [owner, ref, texture, m, uv, kind = 9, center] of pack.instances) {
    if (owner && !ids.has(owner)) continue;
    if (
      ![2, 9, 10, 11, 12].includes(kind) ||
      (center !== undefined && (!Array.isArray(center) || center.length !== 3 || !center.every(Number.isFinite))) ||
      !Number.isInteger(texture) ||
      texture < -1 ||
      texture >= pack.images.length ||
      !isMatrix(m) ||
      !isUV(uv)
    )
      throw Error('Invalid model instance');
    let geometry = shapes.get(ref);
    if (!geometry) {
      const [p, t, f] = entry(pack.meshes, ref);
      const xyz = decode(p, Float32Array),
        st = decode(t, Float32Array),
        indices = decode(f, Uint32Array);
      const n = xyz.length / 3;
      if (
        !n ||
        !Number.isInteger(n) ||
        st.length !== n * 2 ||
        !indices.length ||
        indices.length % 3 ||
        !finite(xyz) ||
        !finite(st) ||
        !validIndices(indices, n)
      )
        throw Error('Invalid container mesh');
      geometry = { xyz, st, indices, n };
      shapes.set(ref, geometry);
    }

    const key = [texture, kind, Math.floor((center?.[0] ?? m[3]) / 16), Math.floor((center?.[2] ?? m[11]) / 16)].join();
    let batch = cells.get(key);
    if (!batch) {
      batch = { texture, kind, parts: [], vertices: 0, elements: 0 };
      cells.set(key, batch);
    }

    batch.vertices += geometry.n;
    batch.elements += geometry.indices.length;
    batch.parts.push({ owner, geometry, m, uv });
    if (owner) found.add(owner);
  }

  const batches = [];
  for (const { parts, vertices, elements, texture, kind } of cells.values()) {
    const xyz = new Float32Array(vertices * 3),
      st = new Float32Array(vertices * 2);
    const indices = new Uint32Array(elements),
      owners = new Uint32Array(elements / 3);
    let v = 0,
      f = 0;
    for (const { owner, geometry, m, uv } of parts) {
      const p = geometry.xyz;
      for (let i = 0; i < geometry.n; i++) {
        const x = entry(p, i * 3),
          y = entry(p, i * 3 + 1),
          z = entry(p, i * 3 + 2);
        const offset = 3 * (v + i);
        xyz[offset] = m[0] * x + m[1] * y + m[2] * z + m[3];
        xyz[offset + 1] = m[4] * x + m[5] * y + m[6] * z + m[7];
        xyz[offset + 2] = m[8] * x + m[9] * y + m[10] * z + m[11];
        st[2 * (v + i)] = entry(geometry.st, i * 2) * uv[0] + uv[2];
        st[2 * (v + i) + 1] = entry(geometry.st, i * 2 + 1) * uv[1] + uv[3];
      }

      owners.fill(owner, f / 3, (f + geometry.indices.length) / 3);
      for (let i = 0; i < geometry.indices.length; i++) indices[f++] = v + required(geometry.indices[i]);
      v += geometry.n;
    }

    batches.push({ xyz, st, indices, owners, texture, kind });
  }

  return { batches, found, furniture: new Set(pack.furniture.map((m) => m.join())) };
}

async function unpack(stream: ReadableStream<Uint8Array<ArrayBuffer>>) {
  const data: unknown = await new Response(stream.pipeThrough(new DecompressionStream('gzip'))).json();
  if (!validPack(data)) throw Error('Invalid model pack');
  return data;
}

// The world renderer loads textures on demand. Only geometry, picking data
// and texture references need to cross the worker boundary.
export async function prepareModels(bytes: ArrayBuffer, containers: ReadonlySet<number>, tier: number) {
  const body = new Response(bytes).body;
  if (!body) throw Error('Missing model data');
  const pack = await unpack(body);
  const result = localBatches(pack, tier, containers);
  const textures = pack.images.map((key, id): [string, string | null | undefined] => [key, pack.details?.[id]]);
  const batches = result.batches.map((batch) => ({
    ...batch,
    spatial: buildIndex(batch.xyz, batch.indices),
    sphere: meshSphere(batch.xyz),
  }));
  return { ...result, batches, textures };
}

export async function localModels(
  tier: number,
  containers: ReadonlySet<number> | null,
  signal: AbortSignal,
  stream = false,
  prepare: typeof prepareModels = prepareModels,
) {
  if (!containers?.size) return null;
  const bundled = bundledModels();
  if (!bundled && (location.hostname !== '127.0.0.1' || location.pathname !== '/')) return null;
  const name = 'containers-' + tier + '.bin';

  const url = (file: string) => new URL('../data/v0.4/art/' + file, import.meta.url);
  const res = bundled
    ? await fetch(url(name), { signal })
    : await fetch('/local/' + name, {
        headers: { 'X-Atlas-Local': '1' },
        cache: 'no-store',
        signal,
      });
  if (!bundled && (res.status === 204 || res.status === 404)) return null;
  if (!res.ok || !res.body) throw Error('Failed to read local pack');

  const images: Map<number, ImageBitmap> = new Map();
  if (stream && bundled) {
    // Use the same compressed byte path as room tiles. Reading a Blob as
    // a stream can create an additional blob: request in WebKit.
    const bytes = await res.arrayBuffer();
    if (signal.aborted) return null;
    const result = await prepare(bytes, containers, tier);
    return signal.aborted ? null : { ...result, images };
  }

  const pack = await unpack(res.body);
  if (signal.aborted) return null;
  const result = localBatches(pack, tier, containers);
  const pending = [...new Set(result.batches.map((b) => b.texture).filter((n) => n >= 0))];

  if (bundled && pack.details) {
    for (const id of pending.slice()) if (pack.details[id]) pending.push(-id - 1);
  }

  async function load() {
    while (pending.length) {
      signal.throwIfAborted();
      const texture = pending.pop();
      if (texture === undefined) break;
      let blob;
      const source = texture < 0 ? pack.details?.[-texture - 1] : pack.images[texture];
      if (source == null) throw Error('Missing model texture');
      if (bundled) {
        if (!/^[0-9a-f]{64}$/.test(source)) throw Error('Invalid texture reference');
        const image = await fetch(url(source + '.bin'), { signal });
        if (!image.ok) throw Error('Missing model texture');
        blob = new Blob([await image.arrayBuffer()], { type: 'image/jpeg' });
      } else blob = new Blob([decode(source, Uint8Array)], { type: 'image/jpeg' });
      images.set(texture, await createImageBitmap(blob, { imageOrientation: 'flipY' }));
      signal.throwIfAborted();
    }
  }

  const loaded = await Promise.allSettled(Array.from({ length: Math.min(pending.length, 4) }, load));
  const failure = loaded.find((job) => job.status === 'rejected');
  if (failure || signal.aborted) {
    for (const image of images.values()) image.close();
    signal.throwIfAborted();
    if (failure) throw failure.reason;
  }

  return { ...result, images };
}
