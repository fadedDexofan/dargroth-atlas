use super::*;

#[test]
fn asymmetric_hierarchy_retains_face_ids_bounds_and_escape_offsets() -> Result<()> {
    let mut tree = Tree::default();
    // Forty coincident triangles per leaf and one crossing the root midpoint.
    // Rotate the long axis so all three bounding coordinates are exercised.
    for axis in 0..3 {
        let mut input = Vec::new();
        for center in [17., -7., 5.] {
            for mut point in [
                [center - 1., 2., 2.],
                [center + 1., 3., 4.],
                [center, 4., 2.],
            ] {
                point.rotate_right(axis);
                input.extend(point.map(f32::to_bits));
            }
        }
        let coords = input.len();
        for _ in 0..40 {
            input.extend([0, 1, 2, 3, 4, 5]);
        }
        input.extend([6, 7, 8]);
        assert_eq!(tree.build(&input, coords)?, 5);
        assert_eq!(
            tree.nodes(),
            [[0, 0, 5], [0, 40, 2], [40, 40, 5], [40, 41, 4], [41, 81, 5]]
        );
        let mut sorted = tree.faces().to_vec();
        sorted.sort_unstable();
        assert!(sorted.into_iter().eq(0..81));
        assert_eq!(tree.faces().get(40), Some(&80));
        assert!(
            tree.faces()
                .get(..40)
                .ok_or(Buffer)?
                .iter()
                .all(|id| id % 2 == 1)
        );
        assert!(
            tree.faces()
                .get(41..)
                .ok_or(Buffer)?
                .iter()
                .all(|id| id % 2 == 0)
        );
        assert_eq!(tree.bounds(), tree.bounds.as_ptr().cast());
        assert_eq!(tree.bounds.len(), 5);
        for (bound, (min, max)) in
            tree.bounds
                .iter()
                .zip([(-8., 18.), (-8., -6.), (4., 18.), (4., 6.), (16., 18.)])
        {
            let mut low = [min, 2., 2.];
            let mut high = [max, 4., 4.];
            low.rotate_right(axis);
            high.rotate_right(axis);
            assert_eq!(bound.low, low);
            assert_eq!(bound.high, high);
        }
    }
    Ok(())
}

#[test]
fn a_degenerate_partition_keeps_each_triangle_once() -> Result<()> {
    let mut tree = Tree::default();
    for input in [
        [2., 2., -4., 2., 2., -4., 2., 2., -4.],
        [0., 1., -2., 0., 1., -2., 9., 1., -2.],
    ] {
        let mut words = input.map(f32::to_bits).to_vec();
        for _ in 0..41 {
            words.extend([0, 1, 2]);
        }
        assert_eq!(tree.build(&words, input.len())?, 1);
        assert_eq!(tree.nodes(), [[0, 41, 1]]);
        assert!(tree.faces().iter().copied().eq(0..41));
    }
    Ok(())
}
