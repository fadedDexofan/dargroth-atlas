//! Screen-space marker placement. All sizes and coordinates use CSS pixels.
//! Each grid stores distinct index chains for anchors and displaced labels.
//! The lowest index wins, preserving layer priority across cell boundaries.

use std::cell::RefCell;
mod mesh;
mod scene;
mod surface;

const NONE: usize = usize::MAX;
const CELL: f64 = 32.;
const ATTEMPTS: usize = 32;

#[derive(Default)]
struct Grid {
    heads: Vec<usize>,
    links: Vec<usize>,
    cols: usize,
}

impl Grid {
    fn reset(&mut self, w: f64, h: f64) {
        // One sentinel cell on each side makes a nine-cell search sufficient.
        self.cols = (w / CELL) as usize + 3;
        self.heads
            .resize(self.cols * ((h / CELL) as usize + 3), NONE);
        self.heads.fill(NONE);
        self.links.clear();
    }

    fn index(&self, p: [f64; 2]) -> usize {
        (p[0] / CELL) as usize + 1 + ((p[1] / CELL) as usize + 1) * self.cols
    }

    fn insert(&mut self, p: [f64; 2]) {
        let slot = self.index(p);
        self.links.push(self.heads[slot]);
        self.heads[slot] = self.links.len() - 1;
    }

    fn first(&self, points: &[[f64; 2]], p: [f64; 2], r: f64) -> Option<usize> {
        debug_assert!(r <= CELL);
        let start = self.index(p) - self.cols - 1;
        let mut best = NONE;
        for row in [start, start + self.cols, start + 2 * self.cols] {
            for &head in &self.heads[row..row + 3] {
                let mut i = head;
                while i != NONE {
                    if i < best && near(points[i], p, r) {
                        best = i;
                    }
                    i = self.links[i];
                }
            }
        }
        (best != NONE).then_some(best)
    }
}

fn near(a: [f64; 2], b: [f64; 2], r: f64) -> bool {
    let dx = a[0] - b[0];
    let dy = a[1] - b[1];
    dx * dx + dy * dy < r * r
}

#[derive(Default)]
struct Engine {
    data: Vec<f64>,
    anchors: Vec<[f64; 2]>,
    labels: Vec<[f64; 2]>,
    anchor_grid: Grid,
    label_grid: Grid,
    placements: Vec<[f64; 6]>,
}

impl Engine {
    fn run(&mut self, n: usize, reserved: usize) {
        // Header: viewport, lower-right control, container offset, map transform.
        let [w, h, left, top, offset, ox, oy, cos, sin, scale]: [f64; 10] =
            self.data[..10].try_into().unwrap();
        assert!((0.0..=65536.).contains(&w) && (0.0..=65536.).contains(&h));
        let (directions, rest) = self.data[10..].split_at(2 * ATTEMPTS);
        let (rows, rest) = rest.split_at(3 * n);
        let (spots, rects) = rest.split_at(reserved * 2);
        let blocked = |[u, v]: [f64; 2]| {
            (u > left && v > top)
                || rects
                    .as_chunks::<4>()
                    .0
                    .iter()
                    .any(|a| u >= a[0] && u <= a[1] && v >= a[2] && v <= a[3])
        };
        self.anchor_grid.reset(w, h);
        self.label_grid.reset(w, h);
        self.anchors.clear();
        self.labels.clear();
        self.placements.clear();

        for (idx, row) in rows.as_chunks::<3>().0.iter().enumerate() {
            let x = ox + scale * (row[0] * cos - row[1] * sin);
            let y = oy + scale * (row[1] * cos + row[0] * sin);
            if !(0.0..=w).contains(&x) || !(0.0..=h).contains(&y) {
                continue;
            }
            let anchor = [x, y];
            let mut label = anchor;
            let mut group = self.anchor_grid.first(&self.anchors, anchor, 25.);
            if group.is_none() {
                let shift = if row[2] == 7. { offset } else { 0. };
                label[1] -= shift;
                for (i, d) in directions.as_chunks::<2>().0.iter().enumerate() {
                    let [u, v] = label;
                    if u >= 12.
                        && v >= 12.
                        && u < w - 12.
                        && v < h - 12.
                        && !blocked(label)
                        && !spots
                            .as_chunks::<2>()
                            .0
                            .iter()
                            .any(|q| near([q[0], q[1]], label, 30.))
                        && self.label_grid.first(&self.labels, label, 27.).is_none()
                    {
                        break;
                    }
                    let r = shift.max(30.) + (i / 10) as f64 * 16.;
                    label = [x + r * d[0], y + r * d[1]];
                }
                let [u, v] = label;
                if blocked(label)
                    || spots
                        .as_chunks::<2>()
                        .0
                        .iter()
                        .any(|q| near([q[0], q[1]], label, 30.))
                    || u < 12.
                    || v < 12.
                    || u > w - 12.
                    || v > h - 12.
                {
                    // A dense spiral can end off screen even for an accessible
                    // anchor. Keep the point selectable in a nearby cluster.
                    if blocked(anchor) || x < 12. || y < 12. || x > w - 12. || y > h - 12. {
                        continue;
                    }
                    let Some(id) = self
                        .label_grid
                        .first(&self.labels, anchor, CELL)
                        .or_else(|| self.labels.iter().position(|&p| near(p, anchor, 80.)))
                    else {
                        continue;
                    };
                    group = Some(id);
                } else {
                    group = self.label_grid.first(&self.labels, label, 24.);
                }
            }
            let id = group.unwrap_or_else(|| {
                self.anchor_grid.insert(anchor);
                self.label_grid.insert(label);
                self.anchors.push(anchor);
                self.labels.push(label);
                self.labels.len() - 1
            });
            self.placements
                .push([idx as f64, id as f64, x, y, label[0], label[1]]);
        }
        // Suppress connector lines hidden under a later pin.
        let mut next = 0;
        for placement in &mut self.placements {
            if placement[1] as usize != next {
                continue;
            }
            if self
                .label_grid
                .first(&self.labels, self.anchors[next], 12.)
                .is_some()
            {
                placement[1] = -(next as f64) - 1.;
            }
            next += 1;
        }
    }
}

thread_local! {static ENGINE:RefCell<Engine>=RefCell::new(Engine::default());}

// One synchronous JS caller owns the returned view until the next API call.
// Rust owns and reuses both buffers. No unchecked pointers enter Rust.
#[unsafe(no_mangle)]
pub extern "C" fn prepare(len: usize) -> *mut f64 {
    ENGINE.with_borrow_mut(|e| {
        e.data.resize(len, 0.);
        e.data.as_mut_ptr()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn layout(rows: usize, spots: usize) -> usize {
    ENGINE.with_borrow_mut(|e| {
        e.run(rows, spots);
        e.placements.len()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn output() -> *const f64 {
    ENGINE.with_borrow(|e| e.placements.as_ptr().cast())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn earliest_neighbor_matches_brute_force() {
        let mut grid = Grid::default();
        let mut points = Vec::new();
        grid.reset(1920., 1080.);
        for i in 0..1500 {
            let p = [((i * 173) % 1921) as f64, ((i * 43) % 1081) as f64];
            for r in [12., 24., 25., 27.] {
                assert_eq!(
                    grid.first(&points, p, r),
                    points.iter().position(|&q| near(p, q, r))
                );
            }
            grid.insert(p);
            points.push(p);
        }
    }
}
