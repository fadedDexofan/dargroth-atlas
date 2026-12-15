// Exercise the adapter through its exports. Compare pointer identity and use
// the owning thread-local buffers for all reads and writes.
use super::*;
use atlas_render::RenderError;

#[test]
fn marker_buffer_and_signed_layout_status() {
    assert!(prepare(usize::MAX).is_null());
    assert!(!prepare(73).is_null());
    assert_eq!(layout(0, 0), -1);
    let input = prepare(77);
    MARKERS.with_borrow_mut(|data| {
        assert_eq!(input, data.as_mut_ptr());
        let mut values = vec![200., 100., 200., 100., 0., 0., 0., 1., 0., 1.];
        values.resize(74, 0.);
        values.extend([40., 30., 2.]);
        data.copy_from_slice(&values);
    });
    assert_eq!(layout(1, 1), -1);
    assert_eq!(layout(1, 0), 1);
    let placed = output();
    LAYOUT.with_borrow(|state| {
        assert_eq!(placed, state.placements().as_ptr().cast());
        assert_eq!(state.placements(), [[0., -1., 40., 30., 40., 30.]]);
    });
    assert!(!prepare(74).is_null());
    assert_eq!(layout(0, 0), 0);
}

#[test]
fn indexed_mesh_returns_packed_vertices_and_bounds() -> Result<(), RenderError> {
    assert!(mesh_input(usize::MAX).is_null());
    let input = mesh_input(13);
    DIAGRAM.with_borrow_mut(|data| {
        assert_eq!(input, data.as_mut_ptr());
        data.copy_from_slice(&[
            0,
            0,
            0,
            1_f32.to_bits(),
            0,
            0,
            0,
            1_f32.to_bits(),
            0,
            0,
            1,
            2,
            3,
        ]);
    });
    assert!(mesh_vertices(9, 3).is_null());
    assert!(!mesh_vertices(9, 4).is_null());
    assert!(mesh_bounds(0).is_null());
    let bounds = mesh_bounds(1);
    MESH.with_borrow_mut(|mesh| -> Result<(), RenderError> {
        let values = mesh.bounds(1)?;
        assert_eq!(values, [0., 0., 0., 1., 1., 0.]);
        assert_eq!(bounds, values.as_ptr());
        Ok(())
    })
}

#[test]
fn frame_reports_invalid_spans_and_returns_depth_and_color() -> Result<(), RenderError> {
    let begin = |width| begin_frame(width, 2, 10., 1., 1., 1., 1., 0., 1., 0., 0., 0., 0., 0.);
    let draw = |right| {
        triangle(
            0, right, 0, 1, 0., 0., 1., 0., 0., 1., 4., 0., 0., 1., 1., 1., 2, 42,
        )
    };
    assert!(finish_frame().is_null());
    assert!(begin(0).is_null());
    assert!(!begin(2).is_null());
    assert_eq!(draw(2), 0);
    assert_eq!(draw(1), 1);
    let depth = depth_buffer();
    let color = finish_frame();
    FRAME.with_borrow_mut(|frame| {
        assert_eq!(depth, frame.depth().as_ptr());
        assert_eq!(frame.depth(), [4., 4., 4., f32::NEG_INFINITY]);
        let pixels = frame.finish()?;
        assert_eq!(color, pixels.as_ptr());
        assert_eq!(pixels, [42, 42, 42, 0]);
        Ok(())
    })
}

#[test]
fn tree_outputs_share_the_completed_index() {
    assert!(tree_input(usize::MAX).is_null());
    let input = tree_input(12);
    GEOMETRY.with_borrow_mut(|data| {
        assert_eq!(input, data.as_mut_ptr());
        data.copy_from_slice(&[
            0,
            0,
            0,
            1_f32.to_bits(),
            0,
            0,
            0,
            1_f32.to_bits(),
            0,
            0,
            1,
            2,
        ]);
    });
    assert_eq!(tree_build(10), 0);
    assert_eq!(tree_build(9), 1);
    let (faces, nodes, bounds) = (tree_faces(), tree_nodes(), tree_bounds());
    TREE.with_borrow(|tree| {
        assert_eq!(faces, tree.faces().as_ptr());
        assert_eq!(tree.faces(), [0]);
        assert_eq!(nodes, tree.nodes().as_ptr().cast());
        assert_eq!(tree.nodes(), [[0, 1, 1]]);
        assert!(!bounds.is_null());
        assert_eq!(bounds, tree.bounds());
    });
}

#[test]
fn visibility_and_candidate_status_follow_table_replacement() -> Result<(), RenderError> {
    let select = || scene_select(0., 0., 0., 10., 10., false, false, usize::MAX);
    let cast = || scene_ray(0., 0., 0., 0., 0., 1., 5., 1.);
    assert!(scene_input(usize::MAX).is_null());
    for flags in [1.5, 1.] {
        let input = scene_input(2);
        let planes = scene_planes();
        SCENE.with_borrow_mut(|scene| -> Result<(), RenderError> {
            assert_eq!(planes, scene.planes().as_mut_ptr());
            scene.planes().fill(0.);
            let rows = scene.prepare(2)?;
            assert_eq!(input, rows.as_mut_ptr().cast());
            for row in rows {
                *row = [-1., -1., 2., 1., 1., 4., 0., 0., 3., 2., flags, 0., 0., 0.];
            }
            Ok(())
        })?;
        if flags.fract() != 0. {
            assert_eq!(select(), 0);
            assert_eq!(cast(), -1);
            continue;
        }
        assert_eq!(select(), 1);
        scene_clip(1.);
        assert_eq!(cast(), 2);
        let candidates = scene_candidates();
        SCENE.with_borrow_mut(|scene| -> Result<(), RenderError> {
            assert_eq!(candidates, scene.candidates().as_ptr());
            assert_eq!(scene.candidates(), [0, 1]);
            // Preparing a table of the same length preserves its columns.
            for row in scene.prepare(2)? {
                assert_eq!([row[12], row[13]], [1., 1.]);
            }
            Ok(())
        })?;
    }
    Ok(())
}

#[test]
fn ray_batch_distinguishes_empty_invalid_and_hit() {
    let input = ray_input();
    assert_eq!(ray_batch(), BATCH);
    INPUT.with_borrow_mut(|data| {
        assert_eq!(input, data.as_mut_ptr().cast());
        let mut face = [-1., -1., 3., 1., -1., 3., 0., 1., 3., 0.].map(f32::to_bits);
        face[9] = 7;
        data.fill(face);
    });
    let cast = |count| ray_cast(count, 0., 0., 0., 0., 0., 1., 0., 5., 4., 0.);
    assert_eq!(cast(0), -1);
    assert_eq!(cast(BATCH + 1), -2);
    assert_eq!(cast(BATCH), 7);
    let hit = ray_hit();
    HIT.with_borrow(|point| {
        assert_eq!(hit, point.as_ptr());
        assert_eq!(*point, [0., 0., 3., 3.]);
    });
    INPUT.with_borrow_mut(|data| data[0][9] = u32::MAX);
    assert_eq!(cast(1), -2);
}

#[test]
fn frame_rejects_nan_cut_and_nonfinite_triangle_heights() {
    let begin = |cut| begin_frame(2, 2, cut, 1., 1., 1., 1., 0., 1., 0., 0., 0., 0., 0.);
    let draw = |a, b, c| {
        triangle(
            0, 1, 0, 1, 0., 0., 1., 0., 0., 1., 4., 0., 0., a, b, c, 2, 42,
        )
    };
    assert!(begin(f64::NAN).is_null());
    for cut in [f64::NEG_INFINITY, f64::INFINITY] {
        assert!(!begin(cut).is_null());
        for h in [f64::NEG_INFINITY, f64::INFINITY, f64::NAN] {
            assert_eq!(draw(h, 0., 0.), 0);
            assert_eq!(draw(0., h, 0.), 0);
            assert_eq!(draw(0., 0., h), 0);
        }
        assert_eq!(draw(0., 0., 0.), 1);
    }
}

#[test]
fn taps_use_the_same_projected_vertices_and_cut_as_the_draw() {
    let tap = |x, y, zb| hit_triangle(x, y, 0., 0., 1., 0., 14., 0., 0., zb, 14., 14., 0., 2.);
    assert!(!begin_frame(15, 15, 0., 1., 1., 1., 1., 0., 1., 0., 0., 0., 0., 0.).is_null());
    assert_eq!(tap(14, 2, 1.), 0);
    assert_eq!(
        triangle(
            0, 14, 0, 14, 0., 0., 14., 0., 14., 14., 0., 1., 2., 1., 0., 0., 6, 42
        ),
        1
    );
    assert!(!finish_frame().is_null());
    for y in 0..=14 {
        assert_eq!(tap(14, y, 1.), 1);
        assert_eq!(tap(13, y, 1.), 0);
        assert_eq!(tap(15, y, 1.), 0);
    }
    assert_eq!(tap(14, 2, 1.1), 0);
}
