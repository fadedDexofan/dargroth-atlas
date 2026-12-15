async function load(url: URL) {
  if (url.protocol === 'file:') return (await import('node:fs/promises')).readFile(url);
  const response = await fetch(url);
  if (!response.ok) throw Error('layout.wasm HTTP ' + response.status);
  return response.arrayBuffer();
}

const module = await WebAssembly.compile(await load(new URL('./layout.wasm', import.meta.url)));

// The compiler exposes WASM functions as generic Function objects. This is
// the JS call contract for crates/atlas-wasm/src/lib.rs (wasm32 pointers).
type Renderer = {
  memory: WebAssembly.Memory;
  prepare: (len: number) => number;
  layout: (rows: number, spots: number) => number;
  output: () => number;
  mesh_input: (words: number) => number;
  mesh_vertices: (coords: number, indices: number) => number;
  mesh_bounds: (triangles: number) => number;
  begin_frame: (
    width: number,
    height: number,
    cut: number,
    scale: number,
    detail: number,
    stretch: number,
    tilt: number,
    rise: number,
    cos: number,
    sin: number,
    x: number,
    y: number,
    ox: number,
    oy: number,
  ) => number;
  triangle: (
    left: number,
    right: number,
    top: number,
    bottom: number,
    ax: number,
    ay: number,
    bx: number,
    by: number,
    cx: number,
    cy: number,
    za: number,
    zb: number,
    zc: number,
    ha: number,
    hb: number,
    hc: number,
    kind: number,
    solid: number,
  ) => number;
  hit_triangle: (
    x: number,
    y: number,
    ax: number,
    ay: number,
    ha: number,
    za: number,
    bx: number,
    by: number,
    hb: number,
    zb: number,
    cx: number,
    cy: number,
    hc: number,
    zc: number,
  ) => number;
  finish_frame: () => number;
  depth_buffer: () => number;
  tree_input: (words: number) => number;
  tree_build: (coords: number) => number;
  tree_faces: () => number;
  tree_bounds: () => number;
  tree_nodes: () => number;
  scene_input: (count: number) => number;
  scene_planes: () => number;
  scene_candidates: () => number;
  scene_select: (
    x: number,
    y: number,
    z: number,
    cut: number,
    reach: number,
    aerial: boolean,
    original: boolean,
    lid: number,
  ) => number;
  scene_clip: (cut: number) => void;
  scene_ray: (
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    limit: number,
    cut: number,
  ) => number;
  ray_batch: () => number;
  ray_input: () => number;
  ray_hit: () => number;
  ray_cast: (
    count: number,
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    near: number,
    far: number,
    cut: number,
    blocked_below: number,
  ) => number;
};

// Keep the runtime checks exhaustive when a TypeScript signature changes.
// WebAssembly exposes arity here, but not the scalar types or buffer layout.
type Arity = {
  [K in Exclude<keyof Renderer, 'memory'>]: Parameters<Renderer[K]>['length'];
};

const functions = Object.entries({
  prepare: 1,
  layout: 2,
  output: 0,
  mesh_input: 1,
  mesh_vertices: 2,
  mesh_bounds: 1,
  begin_frame: 14,
  triangle: 18,
  hit_triangle: 14,
  finish_frame: 0,
  depth_buffer: 0,
  tree_input: 1,
  tree_build: 1,
  tree_faces: 0,
  tree_bounds: 0,
  tree_nodes: 0,
  scene_input: 1,
  scene_planes: 0,
  scene_candidates: 0,
  scene_select: 8,
  scene_clip: 1,
  scene_ray: 8,
  ray_batch: 0,
  ray_input: 0,
  ray_hit: 0,
  ray_cast: 11,
} satisfies Arity);

function checkRenderer(exports: WebAssembly.Exports): asserts exports is Renderer {
  if (!(exports.memory instanceof WebAssembly.Memory))
    throw new WebAssembly.LinkError('layout.wasm requires exported memory');
  for (const [name, count] of functions) {
    const entry = exports[name];
    if (typeof entry !== 'function' || entry.length !== count)
      throw new WebAssembly.LinkError('layout.wasm requires ' + name + ' with ' + count + ' arguments');
  }
}

// Each subsystem can grow its own memory independently of other views.
export function createCore(): Renderer {
  const { exports } = new WebAssembly.Instance(module);
  checkRenderer(exports);
  return exports;
}
