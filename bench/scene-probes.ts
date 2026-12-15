export const heroUpdates = async () => {
  const { atlasState: s } = await import('./src/ui.js');
  const { poi } = await import('./src/catalog.js');
  const chest = poi[0]?.find((r) => r[0] === 7 && String(r[9]) === '205877');
  if (!chest) throw Error('Missing test chest');
  const [, x, z, y] = chest;
  let draws = 0,
    overlays = 0;
  const gl = document.querySelector<HTMLCanvasElement>('#exScene')?.getContext('webgl2');
  if (!gl) throw Error('Missing WebGL 2');
  for (const k of ['drawArrays', 'drawElements', 'drawElementsInstanced', 'drawArraysInstanced'] as const) {
    const orig = gl[k];
    Object.defineProperty(gl, k, {
      configurable: true,
      writable: true,
      value: (...args: unknown[]) => {
        draws++;
        Reflect.apply(orig, gl, args);
      },
    });
  }
  const ctx = document.querySelector<HTMLCanvasElement>('#exLabels')?.getContext('2d');
  if (!ctx) throw Error('Missing overlay canvas');
  const clear = ctx.clearRect.bind(ctx);
  ctx.clearRect = (...args) => {
    overlays++;
    return clear(...args);
  };
  const next = () => new Promise<number>(requestAnimationFrame);
  const tick = (i: number) => {
    s.live = {
      id: 1,
      live: true,
      frame: i,
      tier: 1,
      x: x + i,
      y,
      z,
      dx: 1,
      dz: 0,
      point: [x + i, z],
      hp: 100,
      maxHp: 100,
      sp: 100,
      maxSp: 100,
      kills: 0,
      secrets: 0,
      total: 0,
      locks: 0,
      artifacts: 0,
      events: null,
    };
    window.dispatchEvent(new Event('atlas-position'));
  };
  await next();
  const start = performance.now();
  for (let i = 1; i <= 12; i++) {
    tick(i);
    await next();
    const text = document.querySelector('#exMeta')?.textContent;
    if (!text?.includes('From hero ' + i + '.0 m')) throw Error(text ?? 'Missing distance');
  }
  const result = { overlays, draws, ms: Math.round(performance.now() - start) };
  const lamp = document.getElementById('exLamp');
  if (!lamp) throw Error('Missing lamp');
  lamp.click();
  tick(13);
  await next();
  return { ...result, lampDraws: draws - result.draws };
};

export const modelBatches = async ([tier, fallback]: [number, boolean]) => {
  const { installArt } = await import('./src/art.js');
  const { localModels } = await import('./src/local-models.js');
  const { buildIndex } = await import('./src/scene-index.js');
  const { createRoomLoader } = await import('./src/room-worker.js');
  const rows: unknown = await (await fetch('./data/v0.4/containers-' + tier + '.json')).json();
  if (!Array.isArray(rows)) throw Error('Invalid containers');
  const ids = new Set(
    rows.map((row: unknown) => {
      if (!Array.isArray(row) || typeof row[0] !== 'number') throw Error('Invalid container ID');
      return row[0];
    }),
  );
  installArt({ models: true, world: true, keys: {}, sprites: [] });
  const stop = new AbortController();
  const loader = createRoomLoader(tier, stop.signal);
  const times: PerformanceEntry[] = [];
  const observer = new PerformanceObserver((list) => times.push(...list.getEntries()));
  observer.observe({ type: 'longtask' });
  const start = performance.now();
  const result = await localModels(tier, ids, stop.signal, true, fallback ? undefined : loader.models);
  if (!result || !('textures' in result)) throw Error('Expected bundled container models');
  for (const b of result.batches) b.spatial ??= buildIndex(b.xyz, b.indices);
  const elapsed = performance.now() - start;
  stop.abort();
  observer.takeRecords().forEach((e) => times.push(e));
  await new Promise((resolve) => setTimeout(resolve, 60));
  observer.disconnect();
  const hash = async (x: BufferSource) =>
    Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', x))).join('.');
  const hashes = await Promise.all(
    result.batches.map(async (b) => [
      b.texture,
      b.kind,
      ...(await Promise.all(
        [b.xyz, b.st, b.owners, b.indices, b.spatial.nodes, b.spatial.bounds, b.spatial.faces].map(hash),
      )),
    ]),
  );
  const summary = [...result.found, ...result.furniture, result.textures, hashes];
  const digest = await hash(new TextEncoder().encode(JSON.stringify(summary)));
  if (ids.size !== result.found.size) throw Error('Missing containers');
  return {
    tier,
    count: ids.size,
    batches: hashes.length,
    digest,
    elapsed: Math.round(elapsed),
    longest: Math.max(0, ...times.map((t) => t.duration)),
  };
};

export const sceneDraws = async (tier: number) => {
  const { installArt } = await import('./src/art.js');
  const { dungeon } = await import('./src/dungeon.js');
  const { Mesh, BufferGeometry } = await import('./src/three.js');
  const rows: unknown = await (await fetch('./data/v0.4/containers-' + tier + '.json')).json();
  if (!Array.isArray(rows)) throw Error('Invalid containers');
  const ids = new Set(
    rows.map((row: unknown) => {
      if (!Array.isArray(row) || typeof row[0] !== 'number') throw Error('Invalid container ID');
      return row[0];
    }),
  );
  const first: unknown = rows[0];
  if (!Array.isArray(first) || !Array.isArray(first[2])) throw Error('Missing container transform');
  const matrix: unknown[] = first[2];
  if (typeof matrix[3] !== 'number' || typeof matrix[7] !== 'number' || typeof matrix[11] !== 'number')
    throw Error('Missing container centre');
  const eye: [number, number, number] = [matrix[3] / 1000, matrix[7] / 1000 + 1.6, matrix[11] / 1000 + 2];
  installArt({ models: true, world: true, keys: {}, sprites: [] });
  let status: string | undefined,
    vertices = 0,
    updates = 0;
  const sphere = Reflect.get(BufferGeometry.prototype, 'computeBoundingSphere');
  BufferGeometry.prototype.computeBoundingSphere = function () {
    vertices += this.attributes.position?.count ?? 0;
    sphere.call(this);
  };
  const update = Reflect.get(Mesh.prototype, 'updateMatrixWorld');
  Mesh.prototype.updateMatrixWorld = function (force) {
    if (this.geometry.attributes.kind) updates++;
    update.call(this, force);
  };
  const canvas = document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas');
  if (!(canvas instanceof HTMLCanvasElement)) throw Error('Missing canvas');
  canvas.width = 320;
  canvas.height = 200;
  document.documentElement.replaceWith(canvas);
  const terrain = { faces: [], xyz: [], floorCount: 0, wallStart: 0, propStart: 0 };
  const world = dungeon(
    canvas,
    tier,
    terrain,
    () => {},
    (s) => (status = s),
    () => null,
    [],
    ids,
  );
  await world.start();
  if (world.modelCount !== ids.size || world.worldStatus !== 1) throw Error('Missing models');
  const draw = (yaw: number) => world.draw(eye, yaw, -0.48, 50, true, false, false, false, true);
  // Avoid rasterising incomplete streaming frames under software WebGL.
  // Force a new shadow map at the first measured camera angle.
  const gl = canvas.getContext('webgl2');
  if (!gl) throw Error('Missing WebGL 2');
  const elements = gl.drawElements.bind(gl),
    arrays = gl.drawArrays.bind(gl);
  gl.drawElements = gl.drawArrays = () => {};
  const deadline = performance.now() + 120000;
  do {
    await new Promise((resolve) => setTimeout(resolve, 100));
    draw(-0.001);
    if (status === 'missing' || performance.now() > deadline) throw Error('Scene load: ' + status);
  } while (status !== 'ready' || world.streaming);
  gl.drawElements = elements;
  gl.drawArrays = arrays;
  const pixels = new Uint8Array(canvas.width * canvas.height * 4);
  const views = [];
  updates = 0;
  for (const yaw of [0, 0.05, -0.05, 0]) {
    draw(yaw);
    gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    if (gl.getError() || new Set(pixels).size < 16) throw Error('Invalid frame');

    const hits = [];
    for (let i = -4; i <= 4; i++) for (let j = -3; j <= 3; j++) hits.push(world.inspect(i / 5, j / 4));
    const hash = async (bytes: BufferSource) =>
      Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
        .map((n) => n.toString(16).padStart(2, '0'))
        .join('');
    views.push({ pixels: await hash(pixels), hits: await hash(new TextEncoder().encode(JSON.stringify(hits))) });
  }
  world.dispose();
  return { tier, vertices, updates, views };
};
