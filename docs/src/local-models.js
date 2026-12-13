// Private packs come only from the user's loopback server. No service-worker cache.
function decode(text, Type) {
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);

  return new Type(bytes.buffer);
}

export function localBatches(pack, tier, containers) {
  if (pack.version !== 1 || pack.tier !== tier) throw Error('Unexpected model pack');
  const ids = containers;
  const cells = new Map(),
    shapes = new Map(),
    found = new Set();
  for (const [owner, ref, texture, m, uv] of pack.instances) {
    if (owner && !ids.has(owner)) continue;
    if (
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

    const key = [texture, Math.floor(m[3] / 16), Math.floor(m[11] / 16)].join();
    if (!cells.has(key)) cells.set(key, { texture, parts: [], vertices: 0, elements: 0 });
    const batch = cells.get(key);
    batch.vertices += geometry.n;
    batch.elements += geometry.indices.length;
    batch.parts.push({ owner, geometry, m, uv });
    if (owner) found.add(owner);
  }

  const batches = [];
  for (const { parts, vertices, elements, texture } of cells.values()) {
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

    batches.push({ xyz, st, indices, owners, texture });
  }

  return { batches, found, furniture: new Set(pack.furniture.map((m) => m.join())) };
}

export async function localModels(tier, containers, signal) {
  if (!containers?.size || location.hostname !== '127.0.0.1' || location.pathname !== '/') return null;
  const res = await fetch('/local/containers-' + tier + '.bin', {
    headers: { 'X-Atlas-Local': '1' },
    cache: 'no-store',
    signal,
  });
  if (res.status === 204 || res.status === 404) return null;
  if (!res.ok) throw Error('Failed to read local pack');
  const pack = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).json();
  if (signal.aborted) return null;
  const result = localBatches(pack, tier, containers);
  const images = new Map();
  try {
    for (const { texture } of result.batches) {
      if (texture < 0 || images.has(texture)) continue;
      const blob = new Blob([decode(pack.images[texture], Uint8Array)], { type: 'image/jpeg' });
      images.set(texture, await createImageBitmap(blob, { imageOrientation: 'flipY' }));
      signal.throwIfAborted();
    }
  } catch (error) {
    for (const image of images.values()) image.close();
    throw error;
  }

  return { ...result, images };
}
