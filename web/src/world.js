import { bundledWorld } from './art.js';

// Published tiles use module-relative paths, including on GitHub Pages.
// Only the companion may read from its separate UserData endpoint.
/**
 * @typedef {[hash: string, x: number, z: number, bytes: number, size: number, margin: number]} Tile
 * @typedef {[number, number, number, number]} UV
 * @typedef {Record<number, [string, string | null, UV, number]>} Surfaces
 * @typedef {Record<number, [string, string | null | undefined, UV, number]>} Materials
 * @typedef {{ image: ImageBitmap, dispose(): void }} Texture
 * @typedef {{ map: Texture, size: number, last: number }} Resource
 * @typedef {{
 *   uniforms: {surfaceMap: {value: Texture}, detailMap?: {value: Texture}},
 *   dispose(): void
 * }} Shader
 */
const live = () => location.origin === 'http://127.0.0.1:19747';
/** @param {string} name */
const file = (name, art = false) =>
  new URL('../data/v0.4/' + (art ? 'art/' : 'world/') + name, import.meta.url);
const hash = /^[a-f0-9]{64}$/;
const headers = { 'X-Atlas-World': '1' };

/**
 * @param {number} tier
 * @param {AbortSignal} [signal]
 */
export async function readWorld(tier, signal) {
  if (!live() && !bundledWorld()) return null;
  const r = live()
    ? await fetch('/world/index.json', { signal, headers, cache: 'no-store' })
    : await fetch(file('index.json'), { signal });
  if (r.status === 204) throw Error('Missing world pack');
  if (!r.ok) throw Error('World manifest unavailable');
  /** @type {{version: number, tiers: Tile[][], surfaces: Surfaces, contacts?: Record<string, number[][]>}} */
  const data = await r.json();
  const tiles = data.tiers?.[tier - 1];
  if (
    data.version !== 1 ||
    !tiles?.length ||
    !data.surfaces ||
    !tiles.every(
      (row) =>
        Array.isArray(row) &&
        row.length === 6 &&
        hash.test(row[0]) &&
        row[4] === 16 &&
        row.slice(1).every(Number.isFinite) &&
        row[5] >= 0,
    ) ||
    !Object.values(data.surfaces).every(
      (row) =>
        Array.isArray(row) &&
        hash.test(row[0]) &&
        (row[1] === null || hash.test(row[1])) &&
        Array.isArray(row[2]) &&
        row[2].length === 4 &&
        row[2].every(Number.isFinite) &&
        Number.isFinite(row[3]),
    )
  )
    throw Error('Invalid world manifest');

  return { tiles, surfaces: data.surfaces, contacts: data.contacts, web: !live() };
}

/**
 * @param {string} id
 * @param {AbortSignal} [signal]
 */
export async function worldFile(id, signal, art = false) {
  if (!hash.test(id)) throw Error('Invalid world file');
  const response =
    live() && !art
      ? await fetch('/world/' + id + '.bin', { headers, signal })
      : await fetch(file(id + '.bin', art), { signal });
  if (!response.ok) throw Error('Missing world file');

  return response;
}

// Keep one decoded copy per texture across all visible cells. Shaders refer to
// the same bitmaps even when the game's UV transforms differ.
/**
 * @param {Materials} entries
 * @param {AbortSignal} signal
 * @param {() => void} invalidate
 * @param {(image: ImageBitmap) => Texture} makeTexture
 * @param {(color: Texture, detail: Texture | null, uv: UV, clip: number) => Shader} makeShader
 */
export function worldMaterials(entries, signal, invalidate, makeTexture, makeShader) {
  /** @type {Map<string, Resource>} */
  const resources = new Map(),
    /** @type {Map<number, Shader>} */
    shaders = new Map(),
    /** @type {Set<string>} */
    failed = new Set();
  const budget = 112 * 1024 * 1024;
  let bytes = 0,
    frame = 0,
    busy = 0;
  /** @type {string[]} */
  let queue = [];
  /** @type {Set<string>} */
  const loading = new Set();
  /** @type {Set<string>} */
  const artFiles = new Set();
  /** @type {Map<string, number>} */
  const priorities = new Map();

  /** @param {Resource} item */
  function free(item) {
    bytes -= item.size;
    item.map.image.close();
    item.map.dispose();
    for (const [id, shader] of shaders) {
      if (
        shader.uniforms.surfaceMap.value === item.map ||
        shader.uniforms.detailMap?.value === item.map
      ) {
        shader.dispose();
        shaders.delete(id);
      }
    }
  }

  /** @param {string} key */
  async function load(key) {
    loading.add(key);
    busy++;
    try {
      const response = await worldFile(key, signal, artFiles.has(key));
      const blob = await response.blob();
      signal.throwIfAborted();
      const image = await createImageBitmap(blob, { imageOrientation: 'flipY' });
      if (signal.aborted) {
        image.close();

        return;
      }

      const size = (image.width * image.height * 16) / 3;
      bytes += size;
      resources.set(key, { map: makeTexture(image), size, last: frame });
    } catch {
      if (!signal.aborted) failed.add(key);
    } finally {
      busy--;
      loading.delete(key);
      if (!signal.aborted) {
        invalidate();
        pump();
      }
    }
  }

  function pump() {
    while (busy < 3 && queue.length) {
      const key = queue.pop();
      if (key === undefined) break;
      if (!loading.has(key) && !resources.has(key) && !failed.has(key)) load(key);
    }
  }

  /**
   * @param {string} key
   * @param {number} score
   */
  function request(key, score) {
    const item = resources.get(key);
    if (item) {
      item.last = frame;

      return item.map;
    }

    if (!loading.has(key) && !failed.has(key))
      priorities.set(key, Math.min(score, priorities.get(key) ?? Infinity));

    return null;
  }

  return {
    // Container UVs were already transformed in localBatches. Negative
    // surface IDs keep their material slots separate from Unity terrain IDs.
    /** @param {[string, (string | null)?][]} rows */
    containers(rows) {
      rows.forEach(([base, detail], i) => {
        artFiles.add(base);
        if (detail) artFiles.add(detail);
        entries[-i - 1] = [base, detail, [1, 1, 0, 0], 0];
      });
    },
    begin() {
      frame++;
      priorities.clear();
    },
    /**
     * @param {number} id
     * @param {number} distance
     */
    material(id, distance) {
      const row = entries[id];
      if (!row) return null;
      const [key, normal, uv, clip] = row;
      const color = request(key, distance);
      const detail = normal && distance < 17 ? request(normal, distance + 10) : null;
      if (!color) return null;
      const index = id * 2 + Number(!!detail);
      if (!shaders.has(index)) shaders.set(index, makeShader(color, detail, uv, clip));

      return shaders.get(index);
    },
    end() {
      if (bytes > budget) {
        const old = [...resources]
          .filter(([, value]) => value.last < frame)
          .sort((a, b) => a[1].last - b[1].last);
        for (const [key, item] of old) {
          if (bytes <= budget) break;
          free(item);
          resources.delete(key);
        }
      }

      queue = [...priorities.keys()].sort(
        (a, b) => (priorities.get(b) ?? Infinity) - (priorities.get(a) ?? Infinity),
      );
      pump();
    },
    dispose() {
      queue = [];
      for (const item of resources.values()) free(item);
      resources.clear();
    },
    get streaming() {
      return busy > 0 || queue.length > 0;
    },
    get missing() {
      return failed.size > 0;
    },
  };
}
