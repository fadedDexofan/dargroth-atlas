const url = new URL('./layout.wasm', import.meta.url);
const bytes =
  url.protocol === 'file:'
    ? await (await import('node:fs/promises')).readFile(url)
    : await (await fetch(url)).arrayBuffer();
const module = await WebAssembly.compile(bytes);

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
    ux: number,
    uy: number,
    vx: number,
    vy: number,
    za: number,
    zb: number,
    zc: number,
    ha: number,
    hb: number,
    hc: number,
    kind: number,
    solid: number,
    slant: number,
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

// Each subsystem can grow its own memory independently of other views.
export const createCore = () => new WebAssembly.Instance(module).exports as Renderer;
