use crate::{Buffer, Capacity, Face, Result, resize};
use num_traits::ToPrimitive;

type Point = [f64; 3];

pub struct View {
    pub eye: Point,
    pub cut: f64,
    pub reach: f64,
    pub aerial: bool,
    pub original: bool,
    pub lid: usize,
}

pub struct Ray {
    pub origin: Point,
    pub direction: Point,
    pub far: f64,
    pub cut: f64,
}

// One row per Three.js mesh, kept in scene order. Only the last three
// columns change per frame. No allocation after rebuilding the table.
type Row = [f64; 14];
const SPATIAL: u8 = 1;
const SCENERY: u8 = 2;
const SMALL: u8 = 4;
const DERIVED: u8 = 8;
const RANGE: usize = 11;
const DETAIL: usize = 12;
const VISIBLE: usize = 13;
#[derive(Default)]
pub struct Scene {
    rows: Vec<Row>,
    flags: Vec<u8>,
    planes: [f64; 24],
    candidates: Vec<u32>,
    entry: Vec<f64>,
}

fn norm(x: f64, y: f64, z: f64) -> f64 {
    (x * x + y * y + z * z).sqrt()
}

impl Scene {
    /// # Errors
    /// The scene buffers must fit the address space.
    pub fn prepare(&mut self, count: usize) -> Result<&mut [Row]> {
        self.flags.clear();
        self.flags.try_reserve(count).map_err(|_| Capacity)?;
        resize(&mut self.entry, count, 0.)?;
        resize(&mut self.candidates, count, 0)?;
        resize(&mut self.rows, count, [0.; 14])?;
        Ok(&mut self.rows)
    }

    pub fn planes(&mut self) -> &mut [f64; 24] {
        &mut self.planes
    }

    #[must_use]
    pub fn candidates(&self) -> &[u32] {
        &self.candidates
    }

    fn decode_flags(&mut self) -> Result<()> {
        if self.flags.len() != self.rows.len() {
            self.flags.clear();
            for row in &self.rows {
                let bits = row[10];
                if bits.fract() != 0. || !(0.0..=15.0).contains(&bits) {
                    return Err(Buffer);
                }
                self.flags.push(bits.to_u8().ok_or(Buffer)?);
            }
        }
        Ok(())
    }

    /// # Errors
    /// Rejects rows with fractional or unknown mesh flags.
    pub fn select(&mut self, view: &View) -> Result<()> {
        self.decode_flags()?;
        let View {
            eye: [x, y, z],
            cut,
            reach,
            aerial,
            original,
            lid,
        } = *view;
        for (i, (r, &flags)) in self.rows.iter_mut().zip(&self.flags).enumerate() {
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
        Ok(())
    }

    pub fn clip(&mut self, cut: f64) {
        for (row, &flags) in self.rows.iter_mut().zip(&self.flags) {
            if row[DETAIL] != 0. {
                row[VISIBLE] = f64::from(flags & SPATIAL == 0 || in_view(row, &self.planes, cut));
            }
        }
    }

    /// # Errors
    /// Rejects invalid flags and indices that do not fit the result buffer.
    pub fn intersect(&mut self, ray: &Ray) -> Result<usize> {
        self.decode_flags()?;
        let inverse = ray.direction.map(f64::recip);
        let mut n = 0;
        for (i, ((row, slot), &flags)) in self
            .rows
            .iter()
            .zip(&mut self.entry)
            .zip(&self.flags)
            .enumerate()
        {
            let distance = if flags & SPATIAL == 0 {
                0.
            } else if let Some(d) = entry(row, ray.origin, inverse, ray.far, ray.cut) {
                d
            } else {
                continue;
            };
            *slot = distance;
            n += 1;
            *self.candidates.get_mut(n - 1).ok_or(Buffer)? =
                u32::try_from(i).map_err(|_| Capacity)?;
        }
        let entries = &self.entry;
        let hits = self.candidates.get_mut(..n).ok_or(Buffer)?;
        for end in 1..n {
            let sorted = hits.get_mut(..=end).ok_or(Buffer)?;
            let (id, previous) = sorted.split_last_mut().ok_or(Buffer)?;
            let distance = entries.get(*id as usize).ok_or(Buffer)?;
            let mut position = end;
            for &candidate in previous.iter().rev() {
                if entries.get(candidate as usize).ok_or(Buffer)? <= distance {
                    break;
                }
                position -= 1;
            }
            if position < end {
                sorted.get_mut(position..).ok_or(Buffer)?.rotate_right(1);
            }
        }
        Ok(n)
    }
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

fn entry(b: &Row, origin: [f64; 3], inv: [f64; 3], mut limit: f64, cut: f64) -> Option<f64> {
    let mut near = 0_f64;
    // Reject by floor footprint before testing the clipped vertical span.
    for k in [0, 2, 1] {
        let lo = *b.get(k)?;
        let hi = if k == 1 {
            b.get(k + 3)?.min(cut)
        } else {
            *b.get(k + 3)?
        };
        if hi < lo {
            return None;
        }
        if !inv.get(k)?.is_finite() {
            if *origin.get(k)? < lo || *origin.get(k)? > hi {
                return None;
            }
            continue;
        }
        let a = (lo - *origin.get(k)?) * inv.get(k)?;
        let b = (hi - *origin.get(k)?) * inv.get(k)?;
        near = near.max(a.min(b));
        limit = limit.min(a.max(b));
        if near > limit + 1e-8 {
            return None;
        }
    }
    Some(near)
}

fn cross(a: Point, b: Point) -> Point {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

fn dot(a: Point, b: Point) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn sub(a: Point, b: Point) -> Point {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

// Same double-sided edge tests, operation order and inclusive boundaries
// as Three.js Ray.intersectTriangle, including shared edges.
fn triangle(origin: Point, direction: Point, a: Point, b: Point, c: Point) -> Option<Point> {
    let base_edge = sub(b, a);
    let side_edge = sub(c, a);
    let normal = cross(base_edge, side_edge);
    let det = dot(direction, normal);
    if det == 0. {
        return None;
    }
    let sign = det.signum();
    let rel = sub(origin, a);
    let weight_b = sign * dot(direction, cross(rel, side_edge));
    if weight_b < 0. {
        return None;
    }
    let weight_c = sign * dot(direction, cross(base_edge, rel));
    if weight_c < 0. || weight_b + weight_c > det.abs() {
        return None;
    }
    let parameter = -sign * dot(rel, normal);
    if parameter < 0. {
        return None;
    }
    let parameter = parameter / det.abs();
    Some([
        origin[0] + parameter * direction[0],
        origin[1] + parameter * direction[1],
        origin[2] + parameter * direction[2],
    ])
}

impl Ray {
    /// # Errors
    /// Face IDs must fit the signed return value used by the picker.
    pub fn cast(
        &self,
        data: &[[u32; 10]],
        near: f64,
        blocked_below: f64,
    ) -> Result<Option<(i32, [f64; 4])>> {
        let mut best = None;
        let mut far = self.far;
        for &[ax, ay, az, bx, by, bz, cx, cy, cz, face] in data {
            let point = |p: [u32; 3]| p.map(|v| f64::from(f32::from_bits(v)));
            let Some(hit) = triangle(
                self.origin,
                self.direction,
                point([ax, ay, az]),
                point([bx, by, bz]),
                point([cx, cy, cz]),
            ) else {
                continue;
            };
            if hit[1] > self.cut {
                continue;
            }
            let delta = sub(self.origin, hit);
            let distance = dot(delta, delta).sqrt();
            let id = i32::try_from(face).map_err(|_| Face)?;
            if distance < near
                || distance > far
                || (distance.to_bits() == far.to_bits()
                    && best.is_some_and(|(other, _)| other <= id))
            {
                continue;
            }
            far = distance;
            best = Some((id, [hit[0], hit[1], hit[2], distance]));
            if distance < blocked_below {
                break;
            }
        }
        Ok(best)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RAY: Ray = Ray {
        origin: [0., 1., 0.],
        direction: [0., 0., 1.],
        far: 6.,
        cut: 1.,
    };

    fn face(z: f32, id: u32) -> [u32; 10] {
        let mut triangle = [-1., 0., z, 1., 0., z, 0., 2., z, 0.].map(f32::to_bits);
        triangle[9] = id;
        triangle
    }

    #[test]
    fn replacement_validates_flags_before_reusing_candidates() -> Result<()> {
        let mut scene = Scene::default();
        for (flags, result) in [
            (0., Ok(1)),
            (1.5, Err(Buffer)),
            (16., Err(Buffer)),
            (f64::NAN, Err(Buffer)),
            (1., Ok(0)),
            (0., Ok(1)),
        ] {
            let row = scene.prepare(1)?.first_mut().ok_or(Buffer)?;
            row[10] = flags;
            assert_eq!(result, scene.intersect(&RAY), "flags {flags}");
        }
        Ok(())
    }

    #[test]
    fn near_far_and_height_boundaries_are_inclusive() {
        let triangles = [face(6., 4)];
        assert_eq!(
            Ok(Some((4, [0., 1., 6., 6.]))),
            RAY.cast(&triangles, 6., 0.)
        );
        assert_eq!(Ok(None), RAY.cast(&triangles, 6.5, 0.));
        assert_eq!(Ok(None), RAY.cast(&[face(7., 4)], 0., 0.));
        assert_eq!(Ok(None), Ray { cut: 0.5, ..RAY }.cast(&triangles, 0., 0.));
        assert_eq!(Err(Face), RAY.cast(&[face(4., u32::MAX)], 0., 0.));
    }

    #[test]
    fn nearest_hit_and_face_id_survive_reverse_traversal() {
        let mut faces = [face(4., 1), face(2., 5), face(2., 2)];
        for _ in 0..faces.len() {
            assert_eq!(
                Ok(Some((2, [0., 1., 2., 2.]))),
                RAY.cast(&faces, 0., 0.),
                "faces {faces:?}"
            );
            faces.rotate_left(1);
        }
    }

    #[test]
    fn obstruction_search_only_stops_strictly_below_the_threshold() {
        let faces = [face(4., 1), face(2., 2)];
        assert_eq!(Ok(Some((2, [0., 1., 2., 2.]))), RAY.cast(&faces, 0., 4.));
        assert_eq!(Ok(Some((1, [0., 1., 4., 4.]))), RAY.cast(&faces, 0., 5.));
    }
}

#[cfg(test)]
mod contracts;
