use super::*;

const VIEW: View = View {
    eye: [3., 5., 7.],
    cut: 100.,
    reach: 40.,
    aerial: false,
    original: false,
    lid: usize::MAX,
};

fn box_row(center: Point, extent: f64, flags: u8) -> Row {
    let [x, y, z] = center;
    [
        x - extent,
        y - extent,
        z - extent,
        x + extent,
        y + extent,
        z + extent,
        x,
        y,
        z,
        extent * 2.,
        f64::from(flags),
        0.,
        0.,
        0.,
    ]
}

#[test]
fn selection_uses_box_distance_and_preserves_thresholds_in_every_direction() -> Result<()> {
    let mut scene = Scene::default();
    for axis in 0..3 {
        for sign in [-1., 1.] {
            for (distance, extent, expected) in [
                (0., 1., 1.),
                (10., 1., 1.),
                (10.5, 1., 2.),
                (40., 1., 2.),
                (40.25, 1., 0.),
                (12., 20., 1.),
                (12.25, 20., 2.),
            ] {
                let mut center = VIEW.eye;
                *center.get_mut(axis).ok_or(Buffer)? += sign * (extent + distance);
                let row = box_row(center, extent, SCENERY | SPATIAL);
                *scene.prepare(1)?.first_mut().ok_or(Buffer)? = row;
                scene.select(&VIEW)?;
                let result = scene.rows.first().ok_or(Buffer)?;
                assert_eq!([result[DETAIL]], [expected], "{row:?}");
                if expected > 0. {
                    assert_eq!([result[RANGE]], [distance]);
                }
            }
        }
    }
    for (distance, expected) in [(5., 1.), (5.25, 2.)] {
        let mut long = box_row([15. + distance, 5., 7.], 1., SCENERY | SPATIAL);
        long[0] = 3. + distance;
        long[3] = 27. + distance;
        long[9] = 13.;
        *scene.prepare(1)?.first_mut().ok_or(Buffer)? = long;
        scene.select(&VIEW)?;
        assert_eq!([scene.rows.first().ok_or(Buffer)?[DETAIL]], [expected]);
    }
    let row = box_row([7., 10., 20.], 1., SCENERY | SPATIAL);
    *scene.prepare(1)?.first_mut().ok_or(Buffer)? = row;
    scene.select(&VIEW)?;
    let result = scene.rows.first().ok_or(Buffer)?;
    assert_eq!([result[RANGE], result[DETAIL]], [13., 2.]);
    Ok(())
}

#[test]
fn small_meshes_originals_and_lid_follow_camera_changes() -> Result<()> {
    let mut scene = Scene::default();
    for (distance, ground, air) in [
        (15., 2., 2.),
        (15.25, 0., 2.),
        (22., 0., 2.),
        (22.25, 0., 0.),
    ] {
        let center = [4. + distance, 5., 7.];
        scene.prepare(6)?.copy_from_slice(&[
            box_row(center, 1., SCENERY | SMALL),
            box_row(center, 1., SCENERY),
            box_row(center, 1., DERIVED),
            box_row(center, 1., 0),
            box_row([45., 5., 7.], 1., 0),
            box_row([3., 17., 7.], 1., 0),
        ]);
        let mut view = View {
            lid: 3,
            cut: 15.,
            original: true,
            ..VIEW
        };
        scene.select(&view)?;
        let detail = |s: &Scene| s.rows.iter().map(|r| r[DETAIL]).collect::<Vec<_>>();
        assert_eq!(detail(&scene), [ground, 2., 0., 0., 0., 0.]);
        view.aerial = true;
        view.cut = 15.5;
        view.original = false;
        view.lid = usize::MAX;
        view.reach = 40.5;
        scene.select(&view)?;
        assert_eq!(detail(&scene), [air, 2., 1., 1., 1., 1.]);
        scene.select(&View {
            lid: 0,
            reach: 0.,
            ..VIEW
        })?;
        assert_eq!(detail(&scene), [0.; 6]);
    }
    Ok(())
}

#[test]
fn clip_agrees_with_all_eight_corners_of_the_cut_box() -> Result<()> {
    let mut scene = Scene::default();
    scene.prepare(2)?.copy_from_slice(&[
        box_row([4., 5., 8.], 2., SPATIAL),
        box_row([4., 5., 8.], 2., 0),
    ]);
    scene.select(&VIEW)?;
    for plane in scene.planes().as_chunks_mut::<4>().0 {
        *plane = [0., 0., 0., 1.];
    }
    for cut in [2., 3., 4., 7., 10.] {
        for x in [-3., 1.] {
            for y in [-4., 2.] {
                for z in [-2., 4.] {
                    let mut max = f64::NEG_INFINITY;
                    for i in [2., 6.] {
                        for j in [3., 7_f64.min(cut)] {
                            for k in [6., 10.] {
                                max = max.max(x * i + y * j + z * k);
                            }
                        }
                    }
                    for delta in [-0.002, -0.0005, 0., 1.] {
                        scene
                            .planes()
                            .last_chunk_mut::<4>()
                            .ok_or(Buffer)?
                            .copy_from_slice(&[x, y, z, delta - max]);
                        scene.clip(cut);
                        let [spatial, plain] = scene.rows.as_slice() else {
                            return Err(Buffer);
                        };
                        assert_eq!(
                            [spatial[VISIBLE], plain[VISIBLE]],
                            [f64::from(cut >= 3. && delta >= -0.001), 1.]
                        );
                    }
                }
            }
        }
    }
    Ok(())
}

#[test]
fn candidates_are_stably_sorted_by_entry_and_include_parallel_edges() -> Result<()> {
    let mut scene = Scene::default();
    let ray = Ray {
        origin: [3., 4., 2.],
        direction: [0., 0., 1.],
        cut: 4.,
        far: 8.,
    };
    for sign in [-1., 1.] {
        let ray = Ray {
            direction: [0., -0., sign],
            ..ray
        };
        let at = |x, y, d| box_row([x, y, 2. + sign * d], 1., SPATIAL);
        scene.prepare(12)?.copy_from_slice(&[
            at(4., 5., 9.),
            at(2., 3., 5.),
            at(1., 4., 3.),
            at(3., 4., 5.),
            at(4., 4., 2.),
            at(3., 4., -3.),
            at(3., 4., 9.000_000_005),
            at(3., 4., 9.000_000_02),
            at(3., 4., 0.),
            at(3., 6., 3.),
            at(5., 4., 1.),
            box_row([66.; 3], 1., 0),
        ]);
        let count = scene.intersect(&ray)?;
        assert_eq!(
            scene.candidates().get(..count),
            Some(&[8, 11, 4, 1, 3, 0, 6][..])
        );
    }
    Ok(())
}

#[test]
fn diagonal_rays_use_the_latest_entry_and_earliest_exit() -> Result<()> {
    let mut scene = Scene::default();
    scene.prepare(4)?.copy_from_slice(&[
        box_row([5., 10., 16.], 2., SPATIAL),
        box_row([5., 4., 16.], 2., SPATIAL),
        box_row([6., 10., 19.], 2., SPATIAL),
        box_row([4., 7., 13.], 2., SPATIAL),
    ]);
    let mut ray = Ray {
        origin: [1., 2., 4.],
        direction: [0.25, 0.5, 0.75],
        cut: 10.,
        far: 32.,
    };
    let count = scene.intersect(&ray)?;
    assert_eq!(scene.candidates().get(..count), Some(&[3, 0][..]));
    ray.cut = 13.;
    let count = scene.intersect(&ray)?;
    assert_eq!(scene.candidates().get(..count), Some(&[3, 0, 2][..]));
    Ok(())
}

#[test]
fn triangle_matches_integer_half_planes_in_both_windings() {
    for shift in 0..3 {
        let point = |x, y, z| {
            let mut p = [x, y, z];
            p.rotate_right(shift);
            p
        };
        let corner = point(3., 2., 5.);
        let right = point(7., 2., 5.);
        let top = point(3., 6., 5.);
        for i in -1..=5 {
            for j in -1..=5 {
                let x = 3. + f64::from(i);
                let y = 2. + f64::from(j);
                let hit = point(x, y, 5.);
                let inside = i >= 0 && j >= 0 && i + j <= 4;
                for distance in [-8., 0., 8.] {
                    let origin = point(x - distance * 0.25, y + distance * 0.5, 5. - distance);
                    let direction = point(0.25, -0.5, 1.);
                    let expected = (inside && distance >= 0.).then_some(hit);
                    assert_eq!(triangle(origin, direction, corner, right, top), expected);
                    assert_eq!(triangle(origin, direction, top, right, corner), expected);
                    assert_eq!(
                        triangle(origin, point(1., 1., 0.), corner, right, top),
                        None
                    );
                }
            }
        }
    }
}

#[test]
fn clipping_keeps_a_box_exactly_one_millimetre_outside_the_plane() -> Result<()> {
    let mut scene = Scene::default();
    for axis in 0..3 {
        for sign in [-1., 1.] {
            // The most favourable corner lies at zero along this axis. The
            // constant is the exact signed distance, without cancellation.
            let mut center = [0.; 3];
            *center.get_mut(axis).ok_or(Buffer)? = -sign;
            *scene.prepare(1)?.first_mut().ok_or(Buffer)? = box_row(center, 1., SPATIAL);
            scene.select(&VIEW)?;
            let boundary = -0.001_f64;
            for (distance, visible) in [
                (boundary.next_down(), 0.),
                (boundary, 1.),
                (boundary.next_up(), 1.),
            ] {
                scene.planes().fill(0.);
                *scene.planes().get_mut(axis).ok_or(Buffer)? = sign;
                scene.planes()[3] = distance;
                scene.clip(VIEW.cut);
                assert_eq!([scene.rows.first().ok_or(Buffer)?[VISIBLE]], [visible]);
            }
        }
    }
    Ok(())
}

#[test]
fn candidate_range_includes_the_same_roundoff_margin_as_tree_traversal() -> Result<()> {
    let mut scene = Scene::default();
    let far = 4_f64;
    let edge = far + 1e-8;
    for axis in 0..3 {
        for sign in [-1., 1.] {
            let mut direction = [0.; 3];
            *direction.get_mut(axis).ok_or(Buffer)? = sign;
            let ray = Ray {
                origin: [0.; 3],
                direction,
                far,
                cut: VIEW.cut,
            };
            // A planar face has zero thickness along the ray.
            let mut slab = box_row([0.; 3], 1., SPATIAL);
            for (distance, count) in [(edge.next_down(), 1), (edge, 1), (edge.next_up(), 0)] {
                for k in [axis, axis + 3] {
                    *slab.get_mut(k).ok_or(Buffer)? = sign * distance;
                }
                *scene.prepare(1)?.first_mut().ok_or(Buffer)? = slab;
                assert_eq!(scene.intersect(&ray)?, count);
            }
        }
    }
    Ok(())
}

#[test]
fn clipping_applies_the_plane_margin_to_the_cut_surface() -> Result<()> {
    let mut scene = Scene::default();
    *scene.prepare(1)?.first_mut().ok_or(Buffer)? = box_row([0.; 3], 1., SPATIAL);
    scene.select(&VIEW)?;
    scene.planes().fill(0.);
    scene.planes()[1] = 1.;
    let edge = -0.001_f64;
    for (cut, visible) in [(edge.next_down(), 0.), (edge, 1.), (edge.next_up(), 1.)] {
        scene.clip(cut);
        assert_eq!([scene.rows.first().ok_or(Buffer)?[VISIBLE]], [visible]);
    }
    Ok(())
}

#[test]
fn ray_hits_preserve_input_order_only_for_exact_ties() -> Result<()> {
    let mut scene = Scene::default();
    let ray = Ray {
        origin: [0.; 3],
        direction: [0., 0., 1.],
        far: 8.,
        cut: VIEW.cut,
    };
    // The range tolerance must not blur distinct entry distances.
    let z = 4_f64;
    let depths = [z.next_up(), z, z, z.next_down(), z, z.next_up()];
    for (row, depth) in scene.prepare(depths.len())?.iter_mut().zip(depths) {
        *row = box_row([0., 0., depth], 1., SPATIAL);
        row[2] = depth;
        row[5] = depth;
    }
    let count = scene.intersect(&ray)?;
    assert_eq!(
        scene.candidates().get(..count),
        Some(&[3, 1, 2, 4, 0, 5][..])
    );
    Ok(())
}
