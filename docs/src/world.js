// The game serves these files from UserData. The standalone site never requests them.
const hash = /^[a-f0-9]{64}$/;
const headers = { 'X-Atlas-World': '1' };

export async function readWorld(tier, signal) {
  if (location.origin !== 'http://127.0.0.1:19747') return null;
  const r = await fetch('/world/index.json', { signal, headers, cache: 'no-store' });
  if (r.status === 204) throw Error('Missing world pack');
  if (!r.ok) throw Error('World manifest unavailable');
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

  return { tiles, surfaces: data.surfaces };
}

export async function worldFile(id, signal) {
  if (!hash.test(id)) throw Error('Invalid world file');
  const response = await fetch('/world/' + id + '.bin', { headers, signal });
  if (!response.ok) throw Error('Missing world file');

  return response;
}

// Keep one decoded copy per texture across all visible cells. Shaders refer to
// the same bitmaps even when the game's UV transforms differ.
export function worldMaterials(entries, signal, invalidate, makeTexture, makeShader) {
  const resources = new Map(),
    shaders = new Map(),
    failed = new Set();
  const budget = 112 * 1024 * 1024;
  let bytes = 0,
    frame = 0,
    busy = 0;
  let queue = [];
  const loading = new Set();
  const priorities = new Map();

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

  async function load(key) {
    loading.add(key);
    busy++;
    try {
      const response = await worldFile(key, signal);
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
      if (!loading.has(key) && !resources.has(key) && !failed.has(key)) load(key);
    }
  }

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
    begin() {
      frame++;
      priorities.clear();
    },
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

      queue = [...priorities.keys()].sort((a, b) => priorities.get(b) - priorities.get(a));
      pump();
    },
    dispose() {
      queue = [];
      for (const item of resources.values()) free(item);
      resources.clear();
    },
    get missing() {
      return failed.size > 0;
    },
  };
}
