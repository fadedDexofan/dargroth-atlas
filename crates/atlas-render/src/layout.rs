//! Screen-space marker placement. All sizes and coordinates use CSS pixels.
//! Each grid stores distinct index chains for anchors and displaced labels.
//! The lowest index wins, preserving layer priority across cell boundaries.

use crate::{Buffer, Capacity, Coordinate, Result, Viewport, records, resize};
use num_traits::ToPrimitive;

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
    fn reset(&mut self, width: f64, height: f64) -> Result<()> {
        // One sentinel cell on each side makes a nine-cell search sufficient.
        self.cols = (width / CELL).to_usize().ok_or(Viewport)? + 3;
        resize(
            &mut self.heads,
            self.cols * ((height / CELL).to_usize().ok_or(Viewport)? + 3),
            NONE,
        )?;
        self.heads.fill(NONE);
        self.links.clear();
        Ok(())
    }

    fn index(&self, [x, y]: [f64; 2]) -> Option<usize> {
        let col = (x / CELL).to_usize()?;
        let row = (y / CELL).to_usize()?;
        if col >= self.cols.saturating_sub(2)
            || row >= (self.heads.len() / self.cols).saturating_sub(2)
        {
            return None;
        }
        Some(col + 1 + (row + 1) * self.cols)
    }

    fn insert(&mut self, p: [f64; 2]) -> Result<()> {
        let slot = self.index(p).ok_or(Coordinate)?;
        let head = self.heads.get_mut(slot).ok_or(Coordinate)?;
        self.links.push(*head);
        *head = self.links.len() - 1;
        Ok(())
    }

    fn first(&self, points: &[[f64; 2]], p: [f64; 2], radius: f64) -> Option<usize> {
        debug_assert!(radius <= CELL);
        let start = self.index(p)? - self.cols - 1;
        let mut best = NONE;
        for row in [start, start + self.cols, start + 2 * self.cols] {
            for &head in self.heads.get(row..row + 3)? {
                let mut index = head;
                while index != NONE {
                    if index < best && near(*points.get(index)?, p, radius) {
                        best = index;
                    }
                    index = *self.links.get(index)?;
                }
            }
        }
        (best != NONE).then_some(best)
    }
}

fn near(a: [f64; 2], b: [f64; 2], radius: f64) -> bool {
    let dx = a[0] - b[0];
    let dy = a[1] - b[1];
    dx * dx + dy * dy < radius * radius
}

#[derive(Default)]
pub struct Layout {
    anchors: Vec<[f64; 2]>,
    labels: Vec<[f64; 2]>,
    anchor_grid: Grid,
    label_grid: Grid,
    placements: Vec<[f64; 6]>,
}

impl Layout {
    /// # Errors
    /// Rejects incomplete records, unsupported viewports and unrepresentable indices.
    pub fn run(&mut self, input: &[f64], count: usize, reserved: usize) -> Result<&[[f64; 6]]> {
        let (header, tail) = input.split_first_chunk::<10>().ok_or(Buffer)?;
        let &[width, height, left, top, offset, ox, oy, cos, sin, scale] = header;
        if !(0.0..=65536.).contains(&width) || !(0.0..=65536.).contains(&height) {
            return Err(Viewport);
        }
        let (directions, rest) = tail.split_first_chunk::<{ 2 * ATTEMPTS }>().ok_or(Buffer)?;
        let (rows, rest) = rest
            .split_at_checked(count.checked_mul(3).ok_or(Buffer)?)
            .ok_or(Buffer)?;
        let (spots, rects) = rest
            .split_at_checked(reserved.checked_mul(2).ok_or(Buffer)?)
            .ok_or(Buffer)?;
        let rects = records::<_, 4>(rects)?;
        let blocked = |[u, v]: [f64; 2]| {
            (u > left && v > top)
                || rects
                    .iter()
                    .any(|a| u >= a[0] && u <= a[1] && v >= a[2] && v <= a[3])
        };
        self.anchor_grid.reset(width, height)?;
        self.label_grid.reset(width, height)?;
        self.anchors.clear();
        self.labels.clear();
        self.placements.clear();

        for (idx, row) in rows.as_chunks::<3>().0.iter().enumerate() {
            let x = ox + scale * (row[0] * cos - row[1] * sin);
            let y = oy + scale * (row[1] * cos + row[0] * sin);
            if !(0.0..=width).contains(&x) || !(0.0..=height).contains(&y) {
                continue;
            }
            let anchor = [x, y];
            let mut label = anchor;
            let mut group = self.anchor_grid.first(&self.anchors, anchor, 25.);
            if group.is_none() {
                let shift = if row[2].to_bits() == 7_f64.to_bits() {
                    offset
                } else {
                    0.
                };
                label[1] -= shift;
                for (index, direction) in directions.as_chunks::<2>().0.iter().enumerate() {
                    let [u, v] = label;
                    if u >= 12.
                        && v >= 12.
                        && u < width - 12.
                        && v < height - 12.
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
                    let radius = shift.max(30.) + (index / 10).to_f64().ok_or(Capacity)? * 16.;
                    label = [x + radius * direction[0], y + radius * direction[1]];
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
                    || u > width - 12.
                    || v > height - 12.
                {
                    // A dense spiral can end off screen even for an accessible
                    // anchor. Keep the point selectable in a nearby cluster.
                    if blocked(anchor) || x < 12. || y < 12. || x > width - 12. || y > height - 12.
                    {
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
            self.place(idx, group, anchor, label)?;
        }
        self.hide_connectors()?;
        Ok(&self.placements)
    }

    #[must_use]
    pub fn placements(&self) -> &[[f64; 6]] {
        &self.placements
    }

    fn place(
        &mut self,
        idx: usize,
        group: Option<usize>,
        anchor: [f64; 2],
        label: [f64; 2],
    ) -> Result<()> {
        let [x, y] = anchor;
        let id = if let Some(id) = group {
            id
        } else {
            self.anchor_grid.insert(anchor)?;
            self.label_grid.insert(label)?;
            self.anchors.push(anchor);
            self.labels.push(label);
            self.labels.len() - 1
        };
        self.placements.push([
            idx.to_f64().ok_or(Capacity)?,
            id.to_f64().ok_or(Capacity)?,
            x,
            y,
            label[0],
            label[1],
        ]);
        Ok(())
    }

    fn hide_connectors(&mut self) -> Result<()> {
        // Suppress connector lines hidden under a later pin.
        let mut next = 0;
        for placement in &mut self.placements {
            if placement[1].to_usize() != Some(next) {
                continue;
            }
            if self
                .label_grid
                .first(&self.labels, *self.anchors.get(next).ok_or(Buffer)?, 12.)
                .is_some()
            {
                placement[1] = -placement[1] - 1.;
            }
            next += 1;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_missing_header_and_invalid_viewport() {
        let mut layout = Layout::default();
        assert_eq!(Err(Buffer), layout.run(&[], 0, 0));
        assert_eq!(Err(Viewport), layout.run(&[f64::NAN; 74], 0, 0));
    }

    #[test]
    fn a_marker_on_the_radius_is_outside_the_group() {
        let center = [8., 11.];
        assert!(near(center, [11., 15.], 5.01));
        assert!(!near(center, [11., 15.], 5.));
        assert!(!near(center, [11., 15.], 4.99));
    }

    #[test]
    fn earliest_neighbor_matches_brute_force() -> Result<()> {
        let mut grid = Grid::default();
        let mut points = Vec::new();
        grid.reset(1920., 1080.)?;
        for index in 0..1500 {
            let p = [
                f64::from((index * 173) % 1921),
                f64::from((index * 43) % 1081),
            ];
            for radius in [12., 24., 25., 27.] {
                assert_eq!(
                    grid.first(&points, p, radius),
                    points.iter().position(|&q| near(p, q, radius))
                );
            }
            grid.insert(p)?;
            points.push(p);
        }
        Ok(())
    }
}

#[cfg(test)]
mod contracts;
