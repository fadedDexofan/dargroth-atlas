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

#[test]
fn translated_bounds_split_on_the_longest_side_with_xyz_tie_order() -> Result<()> {
    // Match the original JS index. The comparison uses three times the
    // midpoint because the face key is a sum of three vertex coordinates.
    for (widths, expected) in [
        ([6., 6., 6.], 0),
        ([2., 6., 6.], 1),
        ([6., 3., 6.], 0),
        ([2., 4., 6.], 2),
        ([6., 4., 2.], 0),
    ] {
        for low in [[-50., -20., -10.], [10., 20., 50.], [-1., 0., 8.]] {
            let [x, y, z] = low;
            let [dx, dy, dz] = widths;
            let bounds = Bounds {
                low,
                high: [x + dx, y + dy, z + dz],
            };
            let (axis, threshold) = bounds.split();
            assert_eq!(axis, expected);
            let midpoint = f64::from(*low.get(expected).ok_or(Buffer)?) + 3.;
            assert_eq!([threshold], [3. * midpoint]);
        }
    }
    Ok(())
}

#[test]
fn skewed_meshes_bound_traversal_depth_from_both_directions() -> Result<()> {
    // Each midpoint split separates just one outlier. The original index
    // stops after 22 levels even when the remaining leaf has over 40 faces.
    for sign in [-1_f32, 1.] {
        let mut words = Vec::new();
        for index in 0..=24 {
            let x = if index == 0 {
                0.
            } else {
                sign * 3_f32.powi(index)
            };
            words.extend([x, 0., 0., x, 1., 0., x, 0., 1.].map(f32::to_bits));
        }
        let coords = words.len();
        for _ in 0..41 {
            words.extend([0, 1, 2]);
        }
        for index in 1..=24 {
            let start = index * 3;
            words.extend([start, start + 1, start + 2]);
        }
        let mut tree = Tree::default();
        assert_eq!(tree.build(&words, coords)?, 45);
        let mut sizes: Vec<_> = tree
            .nodes()
            .iter()
            .filter_map(|&[lo, hi, _]| (hi > lo).then_some(hi - lo))
            .collect();
        sizes.sort_unstable();
        assert_eq!(sizes.pop(), Some(43));
        assert_eq!(sizes, [1; 22]);
    }
    Ok(())
}

#[test]
fn reflected_axes_preserve_the_reference_triangle_bound_bytes() -> Result<()> {
    // The scene benchmark hashes the float buffer, including the sign of zero.
    // Reference for this indexed face from buildIndex in bc632ef, also emitted by 0.24.
    let xyz = [-0., 0., 0., 0., -0., 1., 1., -1., 0.].map(f32::to_bits);
    let mut input = xyz.to_vec();
    input.extend([0, 1, 2]);
    let mut tree = Tree::default();
    assert_eq!(tree.build(&input, xyz.len())?, 1);
    let bounds = tree.bounds.first().ok_or(Buffer)?;
    assert_eq!(
        bounds.low.map(f32::to_bits),
        [-0., -1., 0.].map(f32::to_bits)
    );
    assert_eq!(
        bounds.high.map(f32::to_bits),
        [1., 0., 1.].map(f32::to_bits)
    );
    Ok(())
}
