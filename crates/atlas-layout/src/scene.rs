//! Static world geometry. All triangle references use the original, full-detail
//! index buffer. Reordering only the lookup table preserves container owners.
use std::cell::RefCell;

type Box3 = [f32; 6];
const EMPTY: Box3 = [
    f32::INFINITY,
    f32::INFINITY,
    f32::INFINITY,
    f32::NEG_INFINITY,
    f32::NEG_INFINITY,
    f32::NEG_INFINITY,
];

#[derive(Default)]
struct Tree {
    input: Vec<u32>,
    faces: Vec<u32>,
    nodes: Vec<u32>,
    bounds: Vec<Box3>,
    triangles: Vec<Box3>,
}

thread_local! {
    static TREE: RefCell<Tree> = RefCell::default();
}

impl Tree {
    fn build(&mut self, coords: usize) -> bool {
        let (xyz, indices) = self.input.split_at(coords);
        self.faces.clear();
        self.bounds.clear();
        self.nodes.clear();
        self.triangles.clear();
        for (id, face) in indices.as_chunks::<3>().0.iter().enumerate() {
            let mut b = EMPTY;
            for &v in face {
                if v as usize >= coords / 3 {
                    return false;
                }
                let p = v as usize * 3;
                for axis in 0..3 {
                    let value = f32::from_bits(xyz[p + axis]);
                    if value < b[axis] {
                        b[axis] = value;
                    }
                    if value > b[axis + 3] {
                        b[axis + 3] = value;
                    }
                }
            }
            self.triangles.push(b);
            self.faces.push(id as u32);
        }
        self.partition(0, self.faces.len(), 0, coords);
        true
    }

    fn partition(&mut self, lo: usize, hi: usize, depth: usize, coords: usize) {
        let node = self.nodes.len();
        let mut b = EMPTY;
        for &face in &self.faces[lo..hi] {
            let t = self.triangles[face as usize];
            for j in 0..3 {
                if t[j] < b[j] {
                    b[j] = t[j];
                }
                if t[j + 3] > b[j + 3] {
                    b[j + 3] = t[j + 3];
                }
            }
        }
        self.bounds.push(b);
        self.nodes
            .extend([lo as u32, hi as u32, (node / 3 + 1) as u32]);
        if hi - lo <= 40 || depth >= 22 {
            return;
        }
        let span = |k: usize| f64::from(b[k + 3]) - f64::from(b[k]);
        let mut axis = 0;
        for k in 1..3 {
            if span(k) > span(axis) {
                axis = k;
            }
        }
        // Match JS double precision and left-to-right centroid sums at the split.
        let split = 1.5 * (f64::from(b[axis]) + f64::from(b[axis + 3]));
        let coord = |i: usize| {
            f64::from(f32::from_bits(
                self.input[self.input[i] as usize * 3 + axis],
            ))
        };
        let mut mid = lo;
        for i in lo..hi {
            let k = coords + self.faces[i] as usize * 3;
            if coord(k) + coord(k + 1) + coord(k + 2) < split {
                self.faces.swap(mid, i);
                mid += 1;
            }
        }
        if mid == lo || mid == hi {
            return;
        }
        self.partition(lo, mid, depth + 1, coords);
        self.partition(mid, hi, depth + 1, coords);
        // Preorder escape link skips the whole subtree on a miss.
        self.nodes[node + 1] = lo as u32;
        self.nodes[node + 2] = (self.nodes.len() / 3) as u32;
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn tree_input(words: usize) -> *mut u32 {
    TREE.with_borrow_mut(|t| {
        t.input.resize(words, 0);
        t.input.as_mut_ptr()
    })
}
#[unsafe(no_mangle)]
pub extern "C" fn tree_build(coords: usize) -> usize {
    TREE.with_borrow_mut(|t| {
        if !t.build(coords) {
            return 0;
        }
        t.bounds.len()
    })
}
#[unsafe(no_mangle)]
pub extern "C" fn tree_faces() -> *const u32 {
    TREE.with_borrow(|t| t.faces.as_ptr())
}
#[unsafe(no_mangle)]
pub extern "C" fn tree_bounds() -> *const f32 {
    TREE.with_borrow(|t| t.bounds.as_ptr().cast())
}
#[unsafe(no_mangle)]
pub extern "C" fn tree_nodes() -> *const u32 {
    TREE.with_borrow(|t| t.nodes.as_ptr())
}

// One row per Three.js mesh, kept in scene order. Only the last three
// columns change per frame. No allocation after rebuilding the table.
type Row = [f64; 14];
const SPATIAL: u32 = 1;
const SCENERY: u32 = 2;
const SMALL: u32 = 4;
const DERIVED: u32 = 8;
const RANGE: usize = 11;
const DETAIL: usize = 12;
const VISIBLE: usize = 13;
#[derive(Default)]
struct Scene {
    rows: Vec<Row>,
    planes: [f64; 24],
    candidates: Vec<u32>,
    entry: Vec<f64>,
}
thread_local! {
    static SCENE: RefCell<Scene> = RefCell::default();
}

#[unsafe(no_mangle)]
pub extern "C" fn scene_input(count: usize) -> *mut f64 {
    SCENE.with_borrow_mut(|s| {
        s.rows.resize(count, [0.; 14]);
        s.candidates.resize(count, 0);
        s.entry.resize(count, 0.);
        s.rows.as_mut_ptr().cast()
    })
}
#[unsafe(no_mangle)]
pub extern "C" fn scene_planes() -> *mut f64 {
    SCENE.with_borrow_mut(|s| s.planes.as_mut_ptr())
}
#[unsafe(no_mangle)]
pub extern "C" fn scene_candidates() -> *const u32 {
    SCENE.with_borrow(|s| s.candidates.as_ptr())
}

fn norm(x: f64, y: f64, z: f64) -> f64 {
    (x * x + y * y + z * z).sqrt()
}

#[unsafe(no_mangle)]
pub extern "C" fn scene_select(
    x: f64,
    y: f64,
    z: f64,
    cut: f64,
    reach: f64,
    aerial: bool,
    original: bool,
    lid: usize,
) {
    SCENE.with_borrow_mut(|s| {
        for (i, r) in s.rows.iter_mut().enumerate() {
            let flags = r[10] as u32;
            let radius = r[9];
            r[DETAIL] = 0.;
            if i == lid || (original && flags & DERIVED != 0) || r[7] - radius >= cut {
                continue;
            }
            let distance = norm(r[6] - x, r[7] - y, r[8] - z);
            if distance >= radius + reach {
                continue;
            }
            let mut detail = 1.;
            if flags & SCENERY != 0 {
                let d = norm(
                    (r[0] - x).max(x - r[3]).max(0.),
                    (r[1] - y).max(y - r[4]).max(0.),
                    (r[2] - z).max(z - r[5]).max(0.),
                );
                if d > reach || (flags & SMALL != 0 && d > if aerial { 22. } else { 15. }) {
                    continue;
                }
                r[RANGE] = d;
                if d > 5. && distance > 11_f64.max(radius * 0.65 + 6.) {
                    detail = 2.;
                }
            }
            r[DETAIL] = detail;
        }
    })
}

fn in_view(r: &Row, planes: &[f64; 24], cut: f64) -> bool {
    if r[1] > cut {
        return false;
    }
    for &[x, y, z, w] in planes.as_chunks::<4>().0 {
        let d = x * if x > 0. { r[3] } else { r[0] }
            + y * if y > 0. { r[4].min(cut) } else { r[1] }
            + z * if z > 0. { r[5] } else { r[2] }
            + w;
        if d < -0.001 {
            return false;
        }
    }
    true
}

#[unsafe(no_mangle)]
pub extern "C" fn scene_clip(cut: f64) {
    SCENE.with_borrow_mut(|s| {
        for r in &mut s.rows {
            if r[DETAIL] != 0. {
                r[VISIBLE] = f64::from(r[10] as u32 & SPATIAL == 0 || in_view(r, &s.planes, cut));
            }
        }
    })
}

fn entry(b: &[f64], origin: [f64; 3], inv: [f64; 3], mut limit: f64, cut: f64) -> Option<f64> {
    let mut near = 0_f64;
    for k in 0..3 {
        let lo = b[k];
        let hi = if k == 1 { b[k + 3].min(cut) } else { b[k + 3] };
        if hi < lo {
            return None;
        }
        if !inv[k].is_finite() {
            if origin[k] < lo || origin[k] > hi {
                return None;
            }
            continue;
        }
        let a = (lo - origin[k]) * inv[k];
        let b = (hi - origin[k]) * inv[k];
        near = near.max(a.min(b));
        limit = limit.min(a.max(b));
        if near > limit + 1e-8 {
            return None;
        }
    }
    Some(near)
}

#[unsafe(no_mangle)]
pub extern "C" fn scene_ray(
    x: f64,
    y: f64,
    z: f64,
    dx: f64,
    dy: f64,
    dz: f64,
    limit: f64,
    cut: f64,
) -> usize {
    let inv = [1. / dx, 1. / dy, 1. / dz];
    SCENE.with_borrow_mut(|s| {
        let mut n = 0;
        for (i, row) in s.rows.iter().enumerate() {
            let distance = if row[10] as u32 & SPATIAL == 0 {
                0.
            } else if let Some(d) = entry(row, [x, y, z], inv, limit, cut) {
                d
            } else {
                continue;
            };
            // Traverse near boxes first to shorten the ray as soon as it hits.
            s.entry[i] = distance;
            let mut j = n;
            while j > 0 && s.entry[s.candidates[j - 1] as usize] > distance {
                s.candidates[j] = s.candidates[j - 1];
                j -= 1;
            }
            s.candidates[j] = i as u32;
            n += 1;
        }
        n
    })
}

// The renderer owns the full-resolution vertex/index buffers. Stream only
// crossed leaves through a fixed 5 KiB buffer, including original face IDs.
const BATCH: usize = 128;
type V = [f64; 3];
fn cross(a: V, b: V) -> V {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
fn dot(a: V, b: V) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn sub(a: V, b: V) -> V {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

// Same double-sided edge tests, operation order and inclusive boundaries
// as Three.js Ray.intersectTriangle, including shared edges.
fn triangle(o: V, d: V, a: V, b: V, c: V) -> Option<V> {
    let e = sub(b, a);
    let f = sub(c, a);
    let n = cross(e, f);
    let det = dot(d, n);
    if det == 0. {
        return None;
    }
    let sign = det.signum();
    let rel = sub(o, a);
    let u = sign * dot(d, cross(rel, f));
    if u < 0. {
        return None;
    }
    let v = sign * dot(d, cross(e, rel));
    if v < 0. || u + v > det.abs() {
        return None;
    }
    let t = -sign * dot(rel, n);
    if t < 0. {
        return None;
    }
    let t = t / det.abs();
    Some([o[0] + t * d[0], o[1] + t * d[1], o[2] + t * d[2]])
}
thread_local! {
    static INPUT:RefCell<[[u32;10]; BATCH]>=const {RefCell::new([[0;10];BATCH])};
    static HIT:RefCell<[f64;4]>=const {RefCell::new([0.;4])};
}
#[unsafe(no_mangle)]
pub extern "C" fn ray_batch() -> usize {
    BATCH
}

#[unsafe(no_mangle)]
pub extern "C" fn ray_input() -> *mut u32 {
    INPUT.with_borrow_mut(|a| a.as_mut_ptr().cast())
}
#[unsafe(no_mangle)]
pub extern "C" fn ray_hit() -> *const f64 {
    HIT.with_borrow(|a| a.as_ptr())
}
#[unsafe(no_mangle)]
pub extern "C" fn ray_cast(
    count: usize,
    x: f64,
    y: f64,
    z: f64,
    dx: f64,
    dy: f64,
    dz: f64,
    near: f64,
    mut far: f64,
    cut: f64,
    blocked_below: f64,
) -> i32 {
    INPUT.with_borrow(|data| {
        let o = [x, y, z];
        let mut face = None;
        for row in &data[..count] {
            let value = |i: usize| f64::from(f32::from_bits(row[i]));
            let point = |j: usize| [value(j), value(j + 1), value(j + 2)];
            let Some(p) = triangle(o, [dx, dy, dz], point(0), point(3), point(6)) else {
                continue;
            };
            if p[1] > cut {
                continue;
            }
            let delta = sub(o, p);
            let distance = dot(delta, delta).sqrt();
            if distance < near
                || distance > far
                || (distance == far && face.is_some_and(|id| id <= row[9]))
            {
                continue;
            }
            far = distance;
            face = Some(row[9]);
            HIT.with_borrow_mut(|out| *out = [p[0], p[1], p[2], distance]);
            if distance < blocked_below {
                break;
            }
        }
        face.map_or(-1, |id| id as i32)
    })
}
