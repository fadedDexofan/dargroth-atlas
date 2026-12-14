use crate::{Buffer, Capacity, Coordinate, Face, Result, records};

#[derive(Clone, Copy)]
#[repr(C)]
struct Bounds {
    low: [f32; 3],
    high: [f32; 3],
}

impl Bounds {
    const EMPTY: Self = Self {
        low: [f32::INFINITY; 3],
        high: [f32::NEG_INFINITY; 3],
    };

    fn include(&mut self, other: Self) {
        for (low, value) in self.low.iter_mut().zip(other.low) {
            if value < *low {
                *low = value;
            }
        }
        for (high, value) in self.high.iter_mut().zip(other.high) {
            if value > *high {
                *high = value;
            }
        }
    }

    fn split(self) -> (usize, f64) {
        let mut axis = 0;
        let mut width = f64::NEG_INFINITY;
        let mut split = 0.;
        for (i, (a, b)) in self.low.into_iter().zip(self.high).enumerate() {
            let (a, b) = (f64::from(a), f64::from(b));
            if b - a > width {
                axis = i;
                width = b - a;
                split = 1.5 * (a + b);
            }
        }
        (axis, split)
    }
}

#[derive(Default)]
pub struct Tree {
    faces: Vec<u32>,
    nodes: Vec<[u32; 3]>,
    bounds: Vec<Bounds>,
    triangles: Vec<Bounds>,
}

struct Geometry<'a> {
    vertices: &'a [[u32; 3]],
    indices: &'a [[u32; 3]],
}

impl Geometry<'_> {
    fn sum(&self, face: u32, axis: usize) -> Result<f64> {
        let [a, b, c] = *self.indices.get(face as usize).ok_or(Face)?;
        let coord = |i: u32| -> Result<f64> {
            let value = self
                .vertices
                .get(i as usize)
                .and_then(|v| v.get(axis))
                .ok_or(Face)?;
            Ok(f64::from(f32::from_bits(*value)))
        };
        Ok(coord(a)? + coord(b)? + coord(c)?)
    }
}

impl Tree {
    /// # Errors
    /// Rejects incomplete triangles, invalid vertices and unrepresentable node offsets.
    pub fn build(&mut self, input: &[u32], coords: usize) -> Result<usize> {
        self.faces.clear();
        self.bounds.clear();
        self.nodes.clear();
        self.triangles.clear();
        let (xyz, indices) = input.split_at_checked(coords).ok_or(Buffer)?;
        let geometry = Geometry {
            vertices: records(xyz)?,
            indices: records(indices)?,
        };
        for (id, face) in geometry.indices.iter().enumerate() {
            let mut bounds = Bounds::EMPTY;
            for &index in face {
                let point = geometry
                    .vertices
                    .get(index as usize)
                    .ok_or(Face)?
                    .map(f32::from_bits);
                if !point.iter().all(|v| v.is_finite()) {
                    return Err(Coordinate);
                }
                bounds.include(Bounds {
                    low: point,
                    high: point,
                });
            }
            self.triangles.push(bounds);
            self.faces.push(u32::try_from(id).map_err(|_| Capacity)?);
        }
        self.partition(&geometry, 0, self.faces.len(), 0)?;
        Ok(self.nodes.len())
    }

    fn partition(
        &mut self,
        geometry: &Geometry<'_>,
        lo: usize,
        hi: usize,
        depth: usize,
    ) -> Result<()> {
        let node = self.nodes.len();
        let mut bounds = Bounds::EMPTY;
        let faces = self.faces.get_mut(lo..hi).ok_or(Buffer)?;
        for &face in faces.iter() {
            bounds.include(*self.triangles.get(face as usize).ok_or(Face)?);
        }
        self.bounds.push(bounds);
        let word = |i| u32::try_from(i).map_err(|_| Capacity);
        self.nodes.push([word(lo)?, word(hi)?, word(node + 1)?]);
        if faces.len() <= 40 || depth >= 22 {
            return Ok(());
        }
        let (axis, split) = bounds.split();
        let mut mid = 0;
        for i in 0..faces.len() {
            if geometry.sum(*faces.get(i).ok_or(Face)?, axis)? < split {
                faces.swap(mid, i);
                mid += 1;
            }
        }
        if mid == 0 || mid == faces.len() {
            return Ok(());
        }
        self.partition(geometry, lo, lo + mid, depth + 1)?;
        self.partition(geometry, lo + mid, hi, depth + 1)?;
        let escape = word(self.nodes.len())?;
        *self.nodes.get_mut(node).ok_or(Buffer)? = [word(lo)?, word(lo)?, escape];
        Ok(())
    }

    #[must_use]
    pub fn faces(&self) -> &[u32] {
        &self.faces
    }

    #[must_use]
    pub fn nodes(&self) -> &[[u32; 3]] {
        &self.nodes
    }

    #[must_use]
    pub fn bounds(&self) -> *const f32 {
        self.bounds.as_ptr().cast()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn invalid_geometry_does_not_poison_a_rebuild() {
        let mut tree = Tree::default();
        assert_eq!(Err(Face), tree.build(&[0, 0, 0, 0, 1, 0], 3));
        assert_eq!(Err(Buffer), tree.build(&[0; 5], 3));
        assert_eq!(
            Err(Coordinate),
            tree.build(&[f32::NAN.to_bits(), 0, 0, 0, 0, 0], 3)
        );
        assert_eq!(Ok(1), tree.build(&[0; 6], 3));
        assert_eq!(&[[0, 1, 1]], tree.nodes());
    }
}

#[cfg(test)]
mod contracts;
