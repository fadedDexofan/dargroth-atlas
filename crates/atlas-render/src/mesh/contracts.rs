use super::*;

#[test]
fn pitched_edges_and_materials_keep_their_vertex_order() -> Result<()> {
    let xyz = [1., -2., 3., 7., 3., -1., 4., -6., 2.].map(f32::to_bits);
    let mut mesh = Mesh::default();
    let input = [xyz.as_slice(), &[0, 1, 2, 255], &[0, 4]].concat();
    let values = mesh.pack(&input, xyz.len(), 4)?;
    assert_eq!(values.len(), 21);
    for (vertex, point) in values.as_chunks::<7>().0.iter().zip(xyz.as_chunks::<3>().0) {
        assert_eq!([vertex[0], vertex[1], vertex[2]], point.map(f32::from_bits));
        assert_eq!(
            [vertex[3], vertex[4], vertex[5], vertex[6]],
            [6., 5., -4., 511.]
        );
    }
    assert_eq!(mesh.bounds(1)?, [1., -6., -1., 7., 3., 3.]);
    Ok(())
}

#[test]
fn reject_truncated_out_of_range_and_overflowing_buffers() {
    let mut mesh = Mesh::default();
    assert_eq!(mesh.bounds(0), Err(Buffer));
    assert_eq!(mesh.bounds(usize::MAX), Err(Buffer));
    for (coords, indices) in [(2, 4), (3, 3), (3, 4), (9, 0), (3, 8)] {
        assert_eq!(mesh.pack(&[0; 8], coords, indices), Err(Buffer));
    }
    for face in [
        [0, 0, 0, 256],
        [1, 0, 0, 1],
        [0, u32::MAX, 0, 2],
        [0, 0, 1, 3],
    ] {
        assert_eq!(mesh.pack(&[&[0; 3][..], &face].concat(), 3, 4), Err(Face));
    }
    let mut words = vec![0; 7 + 2 * 255];
    words.extend([0, 4]);
    assert_eq!(mesh.pack(&words, 3, 4), Err(Capacity));
}
