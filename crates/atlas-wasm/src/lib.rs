#![cfg_attr(not(target_arch = "wasm32"), forbid(unsafe_code))]

use atlas_render::{Camera, Frame, Layout, Mesh, Ray, Scene, Tree, Triangle, View};
use std::{cell::RefCell, ptr};

const BATCH: usize = 128;
thread_local! {
    static MARKERS: RefCell<Vec<f64>> = const { RefCell::new(Vec::new()) };
    static LAYOUT: RefCell<Layout> = RefCell::default();
    static DIAGRAM: RefCell<Vec<u32>> = const { RefCell::new(Vec::new()) };
    static MESH: RefCell<Mesh> = RefCell::default();
    static FRAME: RefCell<Frame> = RefCell::default();
    static GEOMETRY: RefCell<Vec<u32>> = const { RefCell::new(Vec::new()) };
    static TREE: RefCell<Tree> = RefCell::default();
    static SCENE: RefCell<Scene> = RefCell::default();
    static INPUT: RefCell<[[u32;10]; BATCH]> = const { RefCell::new([[0;10];BATCH]) };
    static HIT: RefCell<[f64;4]> = const { RefCell::new([0.;4]) };
}

fn reserve<T: Default + Clone>(input: &mut Vec<T>, length: usize) -> *mut T {
    if input
        .try_reserve(length.saturating_sub(input.len()))
        .is_err()
    {
        return ptr::null_mut();
    }
    input.resize(length, T::default());
    input.as_mut_ptr()
}

#[must_use]
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn prepare(len: usize) -> *mut f64 {
    MARKERS.with_borrow_mut(|data| reserve(data, len))
}

#[must_use]
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn layout(rows: usize, spots: usize) -> i32 {
    MARKERS.with_borrow(|input| {
        LAYOUT.with_borrow_mut(|layout| match layout.run(input, rows, spots) {
            Ok(placed) => i32::try_from(placed.len()).unwrap_or(-1),
            Err(_) => -1,
        })
    })
}

#[must_use]
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn output() -> *const f64 {
    LAYOUT.with_borrow(|layout| layout.placements().as_ptr().cast())
}

#[must_use]
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn mesh_input(words: usize) -> *mut u32 {
    DIAGRAM.with_borrow_mut(|data| reserve(data, words))
}

#[must_use]
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn mesh_vertices(coords: usize, indices: usize) -> *const f32 {
    DIAGRAM.with_borrow(|data| {
        MESH.with_borrow_mut(|mesh| {
            mesh.pack(data, coords, indices)
                .map_or(ptr::null(), <[f32]>::as_ptr)
        })
    })
}

#[must_use]
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn mesh_bounds(triangles: usize) -> *const f32 {
    MESH.with_borrow_mut(|mesh| mesh.bounds(triangles).map_or(ptr::null(), <[f32]>::as_ptr))
}

#[must_use]
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn begin_frame(
    width: usize,
    height: usize,
    cut: f64,
    scale: f64,
    detail: f64,
    stretch: f64,
    tilt: f64,
    rise: f64,
    cos: f64,
    sin: f64,
    x: f64,
    y: f64,
    ox: f64,
    oy: f64,
) -> *mut u32 {
    FRAME.with_borrow_mut(|frame| {
        frame
            .begin(&Camera {
                width,
                height,
                cut,
                scale,
                detail,
                stretch,
                tilt,
                rise,
                cos,
                sin,
                x,
                y,
                ox,
                oy,
            })
            .map_or(ptr::null_mut(), <[u32]>::as_mut_ptr)
    })
}

#[must_use]
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn triangle(
    left: usize,
    right: usize,
    top: usize,
    bottom: usize,
    ax: f64,
    ay: f64,
    bx: f64,
    by: f64,
    cx: f64,
    cy: f64,
    za: f64,
    zb: f64,
    zc: f64,
    ha: f64,
    hb: f64,
    hc: f64,
    kind: u32,
    solid: u32,
) -> u32 {
    FRAME.with_borrow_mut(|frame| {
        u32::from(
            frame
                .triangle(&Triangle {
                    left,
                    right,
                    top,
                    bottom,
                    ax,
                    ay,
                    bx,
                    by,
                    cx,
                    cy,
                    za,
                    zb,
                    zc,
                    ha,
                    hb,
                    hc,
                    kind,
                    solid,
                })
                .is_ok(),
        )
    })
}

#[must_use]
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn hit_triangle(
    x: usize,
    y: usize,
    ax: f64,
    ay: f64,
    ha: f64,
    za: f64,
    bx: f64,
    by: f64,
    hb: f64,
    zb: f64,
    cx: f64,
    cy: f64,
    hc: f64,
    zc: f64,
) -> u32 {
    FRAME.with_borrow(|frame| {
        u32::from(frame.hits(
            [x, y],
            [[ax, ay, ha, za], [bx, by, hb, zb], [cx, cy, hc, zc]],
        ))
    })
}

#[must_use]
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn finish_frame() -> *const u32 {
    FRAME.with_borrow_mut(|frame| frame.finish().map_or(ptr::null(), <[u32]>::as_ptr))
}

#[must_use]
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn depth_buffer() -> *const f32 {
    FRAME.with_borrow(|frame| frame.depth().as_ptr())
}

#[must_use]
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn tree_input(words: usize) -> *mut u32 {
    GEOMETRY.with_borrow_mut(|data| reserve(data, words))
}

#[must_use]
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn tree_build(coords: usize) -> usize {
    GEOMETRY.with_borrow(|data| TREE.with_borrow_mut(|tree| tree.build(data, coords).unwrap_or(0)))
}

#[must_use]
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn tree_faces() -> *const u32 {
    TREE.with_borrow(|tree| tree.faces().as_ptr())
}

#[must_use]
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn tree_bounds() -> *const f32 {
    TREE.with_borrow(Tree::bounds)
}

#[must_use]
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn tree_nodes() -> *const u32 {
    TREE.with_borrow(|tree| tree.nodes().as_ptr().cast())
}

#[must_use]
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn scene_input(count: usize) -> *mut f64 {
    SCENE.with_borrow_mut(|scene| {
        scene
            .prepare(count)
            .map_or(ptr::null_mut(), |rows| rows.as_mut_ptr().cast())
    })
}

#[must_use]
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn scene_planes() -> *mut f64 {
    SCENE.with_borrow_mut(|scene| scene.planes().as_mut_ptr())
}

#[must_use]
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn scene_candidates() -> *const u32 {
    SCENE.with_borrow(|scene| scene.candidates().as_ptr())
}

#[must_use]
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn scene_select(
    x: f64,
    y: f64,
    z: f64,
    cut: f64,
    reach: f64,
    aerial: bool,
    original: bool,
    lid: usize,
) -> u32 {
    SCENE.with_borrow_mut(|scene| {
        u32::from(
            scene
                .select(&View {
                    eye: [x, y, z],
                    cut,
                    reach,
                    aerial,
                    original,
                    lid,
                })
                .is_ok(),
        )
    })
}

#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn scene_clip(cut: f64) {
    SCENE.with_borrow_mut(|scene| scene.clip(cut));
}

#[must_use]
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn scene_ray(
    x: f64,
    y: f64,
    z: f64,
    dx: f64,
    dy: f64,
    dz: f64,
    limit: f64,
    cut: f64,
) -> i32 {
    let ray = Ray {
        origin: [x, y, z],
        direction: [dx, dy, dz],
        far: limit,
        cut,
    };
    SCENE.with_borrow_mut(|scene| match scene.intersect(&ray) {
        Ok(n) => i32::try_from(n).unwrap_or(-1),
        Err(_) => -1,
    })
}

#[must_use]
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn ray_batch() -> usize {
    BATCH
}

#[must_use]
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn ray_input() -> *mut u32 {
    INPUT.with_borrow_mut(|data| data.as_mut_ptr().cast())
}

#[must_use]
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn ray_hit() -> *const f64 {
    HIT.with_borrow(|hit| hit.as_ptr())
}

#[must_use]
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn ray_cast(
    count: usize,
    x: f64,
    y: f64,
    z: f64,
    dx: f64,
    dy: f64,
    dz: f64,
    near: f64,
    far: f64,
    cut: f64,
    blocked_below: f64,
) -> i32 {
    let ray = Ray {
        origin: [x, y, z],
        direction: [dx, dy, dz],
        far,
        cut,
    };
    INPUT.with_borrow(|data| {
        let Some(batch) = data.get(..count) else {
            return -2;
        };
        match ray.cast(batch, near, blocked_below) {
            Ok(Some((id, point))) => {
                HIT.with_borrow_mut(|hit| *hit = point);
                id
            }
            Ok(None) => -1,
            Err(_) => -2,
        }
    })
}

#[cfg(test)]
mod contracts;
