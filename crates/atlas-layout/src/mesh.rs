//! Pack one diagram into a single vertex stream for WebGL. The input is
//! three consecutive slices of 32-bit words: XYZ floats, indexed triangles
//! with material, and container section ranges in face-array offsets.
use std::cell::RefCell;

thread_local! {
    static INPUT: RefCell<Vec<u32>> = const { RefCell::new(Vec::new()) };
    static VERTICES: RefCell<Vec<f32>> = const { RefCell::new(Vec::new()) };
}

#[unsafe(no_mangle)]
pub extern "C" fn mesh_input(words: usize) -> *mut u32 {
    INPUT.with_borrow_mut(|input| {
        input.resize(words, 0);
        input.as_mut_ptr()
    })
}

fn pack(xyz: &[u32], faces: &[u32], ranges: &[u32], output: &mut Vec<f32>) {
    let point = |index: u32| {
        let i = index as usize * 3;
        [xyz[i], xyz[i + 1], xyz[i + 2]].map(f32::from_bits)
    };
    output.clear();
    output.reserve(faces.len() / 4 * 21);
    let mut section = 0;
    for (i, face) in faces.as_chunks::<4>().0.iter().enumerate() {
        let offset = i * 4;
        while section < ranges.len() && offset >= ranges[section + 1] as usize {
            section += 2;
        }
        // Slot zero means ordinary scenery. Slots are local to this drawing.
        let slot = if section < ranges.len() && offset >= ranges[section] as usize {
            section / 2 + 1
        } else {
            0
        };
        let tag = face[3] + 256 * slot as u32;
        let [a, b, c] = [face[0], face[1], face[2]].map(point);
        // Use the horizontal edge on both halves of a wall for consistent light.
        let (p, q) = if a[2] != b[2] && b[2] == c[2] {
            (b, c)
        } else {
            (a, b)
        };
        let edge = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
        for v in [a, b, c] {
            output.extend_from_slice(&v);
            output.extend_from_slice(&edge);
            output.push(tag as f32);
        }
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn mesh_vertices(coords: usize, indices: usize) -> *const f32 {
    INPUT.with_borrow(|input| {
        let (xyz, rest) = input.split_at(coords);
        let (faces, ranges) = rest.split_at(indices);
        VERTICES.with_borrow_mut(|output| {
            pack(xyz, faces, ranges, output);
            output.as_ptr()
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn slots_follow_ranges_and_wall_halves_share_light() {
        let xyz = [0., 0., 1., 1., 0., 1., 1., 0., 0., 0., 0., 0.].map(f32::to_bits);
        let faces = [0, 1, 2, 2, 0, 2, 3, 2, 0, 1, 2, 9, 0, 1, 2, 10];
        let mut out = vec![];
        pack(&xyz, &faces, &[8, 12, 12, 16], &mut out);
        assert_eq!(out.len(), 84);
        for (i, tri) in out.as_chunks::<21>().0.iter().enumerate() {
            for vertex in tri.as_chunks::<7>().0 {
                assert_eq!(vertex[6], [2., 2., 265., 522.][i]);
                assert_eq!(vertex[3].abs(), 1.);
                assert_eq!(&vertex[4..6], &[0., 0.]);
            }
        }
    }
}
