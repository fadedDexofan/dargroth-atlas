import { bundledWorld } from './art.js';

// Published tiles use module-relative paths, including on GitHub Pages.
// Only the companion may read from its separate UserData endpoint.
type Tile = [hash: string, x: number, z: number, bytes: number, size: number, margin: number];
export type UV = [number, number, number, number];
type Surfaces = Record<number, [string, string | null, UV, number]>;
type Materials = Record<number, [string, string | null | undefined, UV, number]>;
export type Texture = { image: ImageBitmap; dispose(): void };
type Resource = { map: Texture; size: number; last: number };
export type Shader = {
  uniforms: { surfaceMap: { value: Texture }; detailMap?: { value: Texture } };
  dispose(): void;
};

const live = () => location.origin === 'http://127.0.0.1:19747';
const file = (name: string, art = false) =>
  new URL('../data/v0.4/' + (art ? 'art/' : 'world/') + name, import.meta.url);
const hash = /^[a-f0-9]{64}$/;
const headers = { 'X-Atlas-World': '1' };

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const validHash = (value: unknown) => typeof value === 'string' && hash.test(value);

function isTile(row: unknown): row is Tile {
  return (
    Array.isArray(row) &&
    row.length === 6 &&
    validHash(row[0]) &&
    row[4] === 16 &&
    row.slice(1).every(Number.isFinite) &&
    row[5] >= 0
  );
}

function isSurface(row: unknown): row is Surfaces[number] {
  return (
    Array.isArray(row) &&
    row.length === 4 &&
    validHash(row[0]) &&
    (row[1] === null || validHash(row[1])) &&
    Array.isArray(row[2]) &&
    row[2].length === 4 &&
    row[2].every(Number.isFinite) &&
    Number.isFinite(row[3])
  );
}

function entries<T>(value: unknown, valid: (row: unknown) => row is T): value is Record<string, T> {
  return record(value) && Object.values(value).every(valid);
}

function validFallbacks(value: unknown, surfaces: Surfaces): value is Record<number, number> {
  if (!record(value)) return false;
  return Object.entries(value).every(([key, kind]) => {
    const id = Number(key);
    return (
      Number.isInteger(id) &&
      id >= 0 &&
      id < 65535 &&
      String(id) === key &&
      !Object.hasOwn(surfaces, key) &&
      typeof kind === 'number' &&
      [0, 2, 4, 5, 8, 11].includes(kind)
    );
  });
}

function isContactList(value: unknown): value is number[][] {
  return Array.isArray(value) && value.every((row: unknown) => Array.isArray(row) && row.every(Number.isFinite));
}

export async function readWorld(tier: number, signal: AbortSignal | null = null) {
  if (!live() && !bundledWorld()) return null;
  const r = live()
    ? await fetch('/world/index.json', { signal, headers, cache: 'no-store' })
    : await fetch(file('index.json'), { signal });
  if (r.status === 204) throw Error('Missing world pack');
  if (!r.ok) throw Error('World manifest unavailable');

  const data: unknown = await r.json();
  if (!record(data) || data.version !== 1 || !Array.isArray(data.tiers)) throw Error('Invalid world manifest');
  const tiles: unknown = data.tiers[tier - 1];
  const { surfaces, contacts, fallbacks, colliderRoom } = data;
  if (
    !Array.isArray(tiles) ||
    !tiles.length ||
    !tiles.every(isTile) ||
    !entries(surfaces, isSurface) ||
    (colliderRoom !== undefined && typeof colliderRoom !== 'boolean') ||
    (fallbacks !== undefined && !validFallbacks(fallbacks, surfaces)) ||
    (contacts !== undefined && !entries(contacts, isContactList))
  )
    throw Error('Invalid world manifest');

  return { tiles, surfaces, contacts, fallbacks, colliderRoom: tier === 1 && colliderRoom === true, web: !live() };
}

export async function worldFile(id: string, signal: AbortSignal | null = null, art = false) {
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
export function worldMaterials(
  entries: Materials,
  signal: AbortSignal,
  invalidate: () => void,
  makeTexture: (image: ImageBitmap) => Texture,
  makeShader: (color: Texture, detail: Texture | null, uv: UV, clip: number) => Shader,
) {
  const resources: Map<string, Resource> = new Map(),
    shaders: Map<number, Shader> = new Map(),
    failed: Set<string> = new Set();
  const budget = 112 * 1024 * 1024;
  let bytes = 0,
    frame = 0,
    busy = 0;

  let queue: string[] = [];

  const loading: Set<string> = new Set();

  const artFiles: Set<string> = new Set();

  const priorities: Map<string, number> = new Map();

  function free(item: Resource) {
    bytes -= item.size;
    item.map.image.close();
    item.map.dispose();
    for (const [id, shader] of shaders) {
      if (shader.uniforms.surfaceMap.value === item.map || shader.uniforms.detailMap?.value === item.map) {
        shader.dispose();
        shaders.delete(id);
      }
    }
  }

  async function load(key: string) {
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
      if (!loading.has(key) && !resources.has(key) && !failed.has(key)) void load(key);
    }
  }

  function request(key: string, score: number) {
    const item = resources.get(key);
    if (item) {
      item.last = frame;

      return item.map;
    }

    if (!loading.has(key) && !failed.has(key)) priorities.set(key, Math.min(score, priorities.get(key) ?? Infinity));

    return null;
  }

  return {
    // Container UVs were already transformed in localBatches. Negative
    // surface IDs keep their material slots separate from Unity terrain IDs.

    containers(rows: [string, (string | null)?][]) {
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

    material(id: number, distance: number) {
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
        const old = [...resources].filter(([, value]) => value.last < frame).sort((a, b) => a[1].last - b[1].last);
        for (const [key, item] of old) {
          if (bytes <= budget) break;
          free(item);
          resources.delete(key);
        }
      }

      queue = [...priorities.keys()].sort((a, b) => (priorities.get(b) ?? Infinity) - (priorities.get(a) ?? Infinity));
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
