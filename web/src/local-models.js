import { bundledModels } from './art.js';

// Only the bundled edition can fetch art from a non-loopback origin.
/**
 * @typedef {{
 *   version: number, tier: number, meshes: [string, string, string][],
 *   instances: [number, number, number, number[], number[], number?, number[]?][],
 *   images: string[], details?: (string | null)[], furniture: number[][]
 * }} Pack
 * @typedef {{xyz: Float32Array, st: Float32Array, indices: Uint32Array, n: number}} Geometry
 * @typedef {{owner: number, geometry: Geometry, m: number[], uv: number[]}} Part
 * @typedef {{texture: number, kind: number, parts: Part[], vertices: number, elements: number}} Cell
 */
/**
 * @template T
 * @param {string} text
 * @param {new (buffer: ArrayBuffer) => T} Type
 * @returns {T}
 */
function decode(text, Type) {
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);

  return new Type(bytes.buffer);
}

/**
 * @param {Pack} pack
 * @param {number} tier
 * @param {ReadonlySet<number>} containers
 */
export function localBatches(pack, tier, containers) {
  if (pack.version !== 1 || pack.tier !== tier) throw Error('Unexpected model pack');
  const ids = containers;
  /** @type {Map<string, Cell>} */
  const cells = new Map(),
    /** @type {Map<number, Geometry>} */
    shapes = new Map(),
    /** @type {Set<number>} */
    found = new Set();
  for (const [owner, ref, texture, m, uv, kind = 9, center] of pack.instances) {
    if (owner && !ids.has(owner)) continue;
    if (
      ![2, 9, 10, 11, 12].includes(kind) ||
      (center !== undefined &&
        (!Array.isArray(center) || center.length !== 3 || !center.every(Number.isFinite))) ||
      !Number.isInteger(texture) ||
      texture < -1 ||
      texture >= pack.images.length ||
      m.length !== 12 ||
      uv.length !== 4 ||
      !m.every(Number.isFinite) ||
      !uv.every(Number.isFinite)
    )
      throw Error('Invalid model instance');
    let geometry = shapes.get(ref);
    if (!geometry) {
      const [p, t, f] = pack.meshes[ref];
      const xyz = decode(p, Float32Array),
        st = decode(t, Float32Array),
        indices = decode(f, Uint32Array);
      const n = xyz.length / 3;
      if (
        !n ||
        st.length !== n * 2 ||
        !indices.length ||
        indices.length % 3 ||
        !xyz.every(Number.isFinite) ||
        !st.every(Number.isFinite) ||
        indices.some((i) => i >= n)
      )
        throw Error('Invalid container mesh');
      geometry = { xyz, st, indices, n };
      shapes.set(ref, geometry);
    }

    const key = [
      texture,
      kind,
      Math.floor((center?.[0] ?? m[3]) / 16),
      Math.floor((center?.[2] ?? m[11]) / 16),
    ].join();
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
        const x = p[i * 3],
          y = p[i * 3 + 1],
          z = p[i * 3 + 2];
        for (let j = 0; j < 3; j++) {
          const k = j * 4;
          xyz[3 * (v + i) + j] = m[k] * x + m[k + 1] * y + m[k + 2] * z + m[k + 3];
        }

        st[2 * (v + i)] = geometry.st[i * 2] * uv[0] + uv[2];
        st[2 * (v + i) + 1] = geometry.st[i * 2 + 1] * uv[1] + uv[3];
      }

      owners.fill(owner, f / 3, (f + geometry.indices.length) / 3);
      for (const idx of geometry.indices) indices[f++] = v + idx;
      v += geometry.n;
    }

    batches.push({ xyz, st, indices, owners, texture, kind });
  }

  return { batches, found, furniture: new Set(pack.furniture.map((m) => m.join())) };
}

/**
 * @param {number} tier
 * @param {ReadonlySet<number> | null} containers
 * @param {AbortSignal} signal
 */
export async function localModels(tier, containers, signal, stream = false) {
  if (!containers?.size) return null;
  const bundled = bundledModels();
  if (!bundled && (location.hostname !== '127.0.0.1' || location.pathname !== '/')) return null;
  const name = 'containers-' + tier + '.bin';
  /** @param {string} file */
  const url = (file) => new URL('../data/v0.4/art/' + file, import.meta.url);
  const res = bundled
    ? await fetch(url(name), { signal })
    : await fetch('/local/' + name, {
        headers: { 'X-Atlas-Local': '1' },
        cache: 'no-store',
        signal,
      });
  if (!bundled && (res.status === 204 || res.status === 404)) return null;
  if (!res.ok || !res.body) throw Error('Failed to read local pack');
  /** @type {Pack} */
  const pack = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).json();
  if (signal.aborted) return null;
  const result = localBatches(pack, tier, containers);
  /** @type {Map<number, ImageBitmap>} */
  const images = new Map();
  if (stream && bundled) {
    const textures = pack.images.map((key, id) => [key, pack.details?.[id]]);

    return { ...result, images, textures };
  }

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
