use crate::{Buffer, Capacity, Face, Result, records};

#[derive(Default)]
pub struct Mesh {
    vertices: Vec<f32>,
    bounds: Vec<f32>,
}

impl Mesh {
    /// # Errors
    /// Rejects partial records, invalid vertex references and tags outside the GPU picking range.
    pub fn pack(&mut self, input: &[u32], coords: usize, indices: usize) -> Result<&[f32]> {
        self.vertices.clear();
        let (xyz, rest) = input.split_at_checked(coords).ok_or(Buffer)?;
        let (faces, ranges) = rest.split_at_checked(indices).ok_or(Buffer)?;
        let vertices = records::<_, 3>(xyz)?;
        let faces = records::<_, 4>(faces)?;
        let mut sections = records::<_, 2>(ranges)?;
        let point = |index: u32| -> Result<[f32; 3]> {
            Ok(vertices
                .get(index as usize)
                .ok_or(Face)?
                .map(f32::from_bits))
        };
        self.vertices
            .try_reserve(faces.len().checked_mul(21).ok_or(Capacity)?)
            .map_err(|_| Capacity)?;
        let mut section = 1_u16;
        for (index, &[ia, ib, ic, kind]) in faces.iter().enumerate() {
            let offset = index * 4;
            while let Some(([_, end], tail)) = sections.split_first() {
                if offset < *end as usize {
                    break;
                }
                sections = tail;
                section = section.checked_add(1).ok_or(Capacity)?;
            }
            let slot = if sections
                .first()
                .is_some_and(|[first, _]| offset >= *first as usize)
            {
                section
            } else {
                0
            };
            let tag = u16::from_le_bytes([
                u8::try_from(kind).map_err(|_| Face)?,
                u8::try_from(slot).map_err(|_| Capacity)?,
            ]);
            let (a, b, c) = (point(ia)?, point(ib)?, point(ic)?);
            let (start, end) = if a[2].partial_cmp(&b[2]) != Some(std::cmp::Ordering::Equal)
                && b[2].partial_cmp(&c[2]) == Some(std::cmp::Ordering::Equal)
            {
                (b, c)
            } else {
                (a, b)
            };
            let edge = [end[0] - start[0], end[1] - start[1], end[2] - start[2]];
            for vertex in [a, b, c] {
                self.vertices.extend(vertex);
                self.vertices.extend(edge);
                self.vertices.push(f32::from(tag));
            }
        }
        Ok(&self.vertices)
    }

    /// # Errors
    /// A group must contain at least one triangle and fit the address space.
    pub fn bounds(&mut self, triangles: usize) -> Result<&[f32]> {
        let size = triangles.checked_mul(21).filter(|n| *n > 0).ok_or(Buffer)?;
        self.bounds.clear();
        for group in self.vertices.chunks(size) {
            let mut lo = [f32::INFINITY; 3];
            let mut hi = [f32::NEG_INFINITY; 3];
            for vertex in group.as_chunks::<7>().0 {
                for ((min, max), &value) in lo.iter_mut().zip(&mut hi).zip(vertex) {
                    *min = min.min(value);
                    *max = max.max(value);
                }
            }
            self.bounds.extend(lo);
            self.bounds.extend(hi);
        }
        Ok(&self.bounds)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_vertex_is_in_its_batch_including_partial_tail() -> Result<()> {
        let mut mesh = Mesh::default();
        for index in 0_u16..105 {
            let x = f32::from(index % 19);
            mesh.vertices
                .extend([x, -x, f32::from(index), 88., 91., 92., 93.]);
        }
        let vertices = mesh.vertices.clone();
        for size in 1..=36 {
            let out = mesh.bounds(size)?;
            assert_eq!(out.len(), 35_usize.div_ceil(size) * 6);
            for (index, vertex) in vertices.as_chunks::<7>().0.iter().enumerate() {
                let b = out
                    .as_chunks::<6>()
                    .0
                    .get(index / (size * 3))
                    .ok_or(Buffer)?;
                for ((low, high), value) in b.iter().zip(b.iter().skip(3)).zip(vertex) {
                    assert!(low <= value && value <= high);
                }
                assert!(b[3] <= 18.);
            }
        }
        Ok(())
    }

    #[test]
    fn slots_follow_ranges_and_wall_halves_share_light() -> Result<()> {
        let xyz = [0., 0., 1., 1., 0., 1., 1., 0., 0., 0., 0., 0.].map(f32::to_bits);
        let faces = [0, 1, 2, 2, 0, 2, 3, 2, 0, 1, 2, 9, 0, 1, 2, 10];
        let mut mesh = Mesh::default();
        let out = mesh.pack(
            &[xyz.as_slice(), &faces, &[8, 12, 12, 16]].concat(),
            xyz.len(),
            faces.len(),
        )?;
        assert_eq!(out.len(), 84);
        for (index, tri) in out.as_chunks::<21>().0.iter().enumerate() {
            for vertex in tri.as_chunks::<7>().0 {
                assert_eq!(
                    [2_f32, 2., 265., 522.].get(index).ok_or(Buffer)?.to_bits(),
                    vertex[6].to_bits()
                );
                assert_eq!(1_f32.to_bits(), vertex[3].abs().to_bits());
                assert_eq!([0., 0.], [vertex[4], vertex[5]]);
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod contracts;
