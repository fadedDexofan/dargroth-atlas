use super::*;

const WALL_CAMERA: Camera = Camera {
    scale: 5.,
    detail: 5.,
    tilt: 0.6,
    rise: 0.8,
    y: 8.,
    ..CAMERA
};

#[test]
fn narrow_wall_cut_keeps_only_rows_at_or_below_the_plane() -> Result<()> {
    // Project a one-metre wall to A(0,0), B(16,0), C(16,8).
    // Its diagonal edge is x = 2y and the height falls by 1/8 m per row.
    let face = Triangle {
        left: 0,
        right: 16,
        top: 0,
        bottom: 8,
        ax: 0.,
        ay: 0.,
        bx: 16.,
        by: 0.,
        cx: 16.,
        cy: 8.,
        za: 1.2,
        zb: 0.,
        zc: -1.2,
        hc: 0.,
        kind: 2,
        ..FACE
    };
    let mut frame = Frame::default();
    for (cut, first_row) in [(0., 8), (0.5_f64.next_down(), 5), (0.5, 4), (1., 0)] {
        frame.begin(&Camera { cut, ..WALL_CAMERA })?;
        frame.triangle(&face)?;
        for (i, (&color, &depth)) in frame.color.iter().zip(frame.depth()).enumerate() {
            let (x, y) = (i % CAMERA.width, i / CAMERA.width);
            let expected = if (first_row..=8).contains(&y) && (2 * y..=16).contains(&x) {
                (
                    COLOR,
                    ((8 - y).to_f64().ok_or(Coordinate)? * 0.15)
                        .to_f32()
                        .ok_or(Coordinate)?,
                )
            } else {
                (0, f32::NEG_INFINITY)
            };
            assert_eq!((color, depth), expected, "cut {cut} at ({x}, {y})");
        }
    }
    Ok(())
}

// A(0,0) and B(w,2) are one metre above the floor. Only C(w,10) touches it.
fn sloping_wall(right: usize) -> Result<Triangle> {
    let w = right.to_f64().ok_or(Coordinate)?;
    Ok(Triangle {
        left: 0,
        right,
        top: 0,
        bottom: 10,
        ax: 0.,
        ay: 0.,
        bx: w,
        by: 2.,
        cx: w,
        cy: 10.,
        za: 1.2,
        zb: 8. / 15.,
        zc: -2. / 3.,
        hc: 0.,
        kind: 2,
        ..FACE
    })
}

#[test]
fn sloping_wall_floor_vertex_survives_a_cut_at_floor_level() -> Result<()> {
    let mut frame = Frame::default();
    for right in 23..=27 {
        frame.begin(&Camera {
            cut: 0.,
            ..WALL_CAMERA
        })?;
        frame.triangle(&sloping_wall(right)?)?;
        let pixel = 10 * CAMERA.width + right;
        assert_eq!(frame.color.get(pixel), Some(&COLOR), "width {right}");
        assert_eq!(
            frame.depth().get(pixel),
            Some(&(8_f32 / 15.)),
            "width {right}"
        );
        assert_eq!(frame.depth().iter().filter(|z| z.is_finite()).count(), 1);
    }
    Ok(())
}

#[test]
fn sloping_wall_wins_the_depth_tie_where_it_meets_the_floor() -> Result<()> {
    // Centre the camera on the floor edge. The floor and wall have depth
    // zero at C, so the later face owns the pixel at the junction.
    let mut frame = Frame::default();
    let floor = Triangle {
        left: 0,
        right: 50,
        top: 10,
        bottom: 18,
        ax: 0.,
        ay: 10.,
        bx: 50.,
        by: 10.,
        cx: 0.,
        cy: 18.,
        za: 0.,
        zb: 0.,
        zc: 32. / 15.,
        ha: 0.,
        hb: 0.,
        hc: 0.,
        solid: 1,
        ..FACE
    };
    for right in 23..=34 {
        frame.begin(&Camera {
            y: 10.,
            cut: 2.,
            ..WALL_CAMERA
        })?;
        let pixel = 10 * CAMERA.width + right;
        frame.triangle(&floor)?;
        assert_eq!(frame.color.get(pixel), Some(&1));
        frame.triangle(&Triangle {
            za: 2. / 3.,
            ..sloping_wall(right)?
        })?;
        assert_eq!(frame.color.get(pixel), Some(&COLOR), "width {right}");
    }
    Ok(())
}

#[test]
fn a_cut_clips_each_corner_of_a_sloped_surface() -> Result<()> {
    let mut frame = Frame::default();
    for (ha, hb, hc, hidden) in [
        (1., 0., 0., 0),
        (0., 1., 0., 16),
        (0., 0., 1., 8 * CAMERA.width),
    ] {
        frame.begin(&Camera {
            cut: 0.5,
            ..WALL_CAMERA
        })?;
        frame.triangle(&Triangle {
            left: 0,
            right: 16,
            top: 0,
            bottom: 8,
            ax: 0.,
            ay: 0.,
            bx: 16.,
            by: 0.,
            cx: 0.,
            cy: 8.,
            ha,
            hb,
            hc,
            kind: 2,
            ..FACE
        })?;
        for index in [0, 16, 8 * CAMERA.width] {
            let expected = if index == hidden { 0 } else { COLOR };
            assert_eq!(
                frame.color.get(index),
                Some(&expected),
                "hidden {hidden}, pixel {index}"
            );
        }
    }
    Ok(())
}

#[test]
fn tier_one_wall_edge_stays_visible_only_at_the_inclusive_cut() -> Result<()> {
    // Tier I at (91.5, 214.5) looking straight down the Z axis. Translate
    // each projection by integer pixels to fit this small test frame.
    let mut frame = Frame::default();
    for (width, top) in [
        (694.419_982_910_156_2 - 682., 207.257_888_793_945_3 - 210.),
        (48., 166.126_327_514_648_44 - 210.),
    ] {
        let right = width.to_usize().ok_or(Coordinate)?;
        let wall = Triangle {
            left: 0,
            right,
            top: 0,
            bottom: 0,
            ax: 0.,
            ay: top,
            bx: width,
            by: 0.,
            cx: 0.,
            cy: 0.,
            za: 0.,
            zb: 0.,
            zc: 0.,
            ha: f64::from(1.1_f32),
            hb: 0.,
            hc: 0.,
            kind: 2,
            ..FACE
        };
        for (cut, expected) in [(0., COLOR), (0_f64.next_down(), 0)] {
            frame.begin(&Camera { cut, ..CAMERA })?;
            frame.triangle(&wall)?;
            for x in 0..=right {
                assert_eq!(
                    frame.color.get(x),
                    Some(&expected),
                    "width {width}, cut {cut}, x {x}"
                );
            }
        }
    }
    Ok(())
}

// A screen vertex contains the map's f32 projection (x, y) and elevation.
// Recover depth for the orthographic camera and use the same determinant
// as surface.ts. Test both windings against the same geometric answer.
fn check_wall_cut(
    scale: f64,
    points: [[f32; 3]; 3],
    pixel: (usize, usize),
    visible: bool,
) -> Result<()> {
    check_wall_cut_at(scale, points, pixel, visible, 0.)
}

fn check_wall_cut_at(
    scale: f64,
    [origin, b, c]: [[f32; 3]; 3],
    (x, y): (usize, usize),
    visible: bool,
    cut: f64,
) -> Result<()> {
    let camera = Camera {
        scale,
        detail: scale,
        cut,
        height: 70,
        ..WALL_CAMERA
    };
    let depth = |row: f64, h: f64| {
        ((row - camera.y) * camera.rise / scale + h * camera.stretch) / camera.tilt
    };
    let [ax, ay, ha] = origin.map(f64::from);
    let mut frame = Frame::default();
    for [second, third] in [[b, c], [c, b]] {
        let [bx, by, hb] = second.map(f64::from);
        let [cx, cy, hc] = third.map(f64::from);
        let za = depth(ay, ha);
        frame.begin(&camera)?;
        frame.triangle(&Triangle {
            left: ax
                .min(bx)
                .min(cx)
                .ceil()
                .max(0.)
                .to_usize()
                .ok_or(Coordinate)?,
            right: ax.max(bx).max(cx).floor().to_usize().ok_or(Coordinate)?,
            top: ay
                .min(by)
                .min(cy)
                .ceil()
                .max(0.)
                .to_usize()
                .ok_or(Coordinate)?,
            bottom: ay.max(by).max(cy).floor().to_usize().ok_or(Coordinate)?,
            ax,
            ay,
            bx,
            by,
            cx,
            cy,
            za,
            zb: depth(by, hb) - za,
            zc: depth(cy, hc) - za,
            ha,
            hb,
            hc,
            kind: 2,
            ..FACE
        })?;
        let pixel = y * camera.width + x;
        assert_eq!(
            frame.depth().get(pixel).ok_or(Buffer)?.is_finite(),
            visible,
            "pixel ({x},{y}) of {origin:?}, {second:?}, {third:?}"
        );
        assert_eq!(
            frame.color.get(pixel),
            Some(&(if visible { COLOR } else { 0 }))
        );
    }
    Ok(())
}

#[test]
fn a_sloping_floor_edge_includes_its_midpoint_but_not_the_wall_above() -> Result<()> {
    // Projected wall height 12 px. (11,11) is the exact midpoint of AC.
    let wall = [[0., 10., 0.], [22., 0., 1.], [22., 12., 0.]];
    check_wall_cut(7.5, wall, (11, 11), true)?;
    check_wall_cut(7.5, wall, (11, 10), false)?;

    // At d=0 the floor edge runs through (1,1). Move A and C by one
    // spacing below 2 in f32. The signed area at (1,1) is now exactly
    // (2+d) - (1+d)(2-d) = d² > 0, on the wall side of the cut.
    for delta in [0., f32::EPSILON] {
        let adjacent = 2. - delta;
        check_wall_cut(
            7.5,
            [[0., -delta, 0.], [adjacent, -10., 1.], [adjacent, 2., 0.]],
            (1, 1),
            delta == 0.,
        )?;
    }
    Ok(())
}

#[test]
fn a_wall_crossing_the_viewport_keeps_its_floor_vertex() -> Result<()> {
    // A metre projects to 98 pixels. The first wall crosses the left
    // edge of the viewport, the second crosses the top. The lower right
    // vertex belongs to the floor on both walls.
    let floor = [49., 49., 0.];
    let upper = [49., -49., 1.];
    check_wall_cut(61.25, [[-49., 49., 1.], floor, upper], (49, 49), true)?;
    check_wall_cut(61.25, [upper, floor, [-49., -49., 1.]], (49, 49), true)?;
    check_wall_cut(61.25, [upper, floor, [-49., 49., 0.]], (49, 49), true)?;
    check_wall_cut(61.25, [upper, floor, [-49., 49., 0.]], (49, 48), false)?;
    Ok(())
}

#[test]
fn either_half_of_a_wall_keeps_its_single_vertex_on_the_cut() -> Result<()> {
    // Two vertical sides project to y=0..8 and y=3..11. The diagonal
    // connects the lower left to the upper right. Winding stays fixed.
    let mut frame = Frame::default();
    let lower = [0., 8., 0., 0.];
    let upper = [20., 3., 1., 2.];
    for (mut points, [x, y], cut, top, bottom, depth) in [
        ([lower, upper, [0., 0., 1., 1.2]], [0, 8], 0., 0, 8, 0.),
        ([lower, [20., 11., 0., 0.8], upper], [20, 3], 1., 3, 11, 2.),
    ] {
        for _ in 0..3 {
            let [[ax, ay, ha, za], [bx, by, hb, zb], [cx, cy, hc, zc]] = points;
            frame.begin(&Camera { cut, ..WALL_CAMERA })?;
            frame.triangle(&Triangle {
                left: 0,
                right: 20,
                top,
                bottom,
                ax,
                ay,
                bx,
                by,
                cx,
                cy,
                ha,
                hb,
                hc,
                za,
                zb: zb - za,
                zc: zc - za,
                kind: 2,
                ..FACE
            })?;
            let pixel = y * CAMERA.width + x;
            assert_eq!(frame.color.get(pixel), Some(&COLOR), "{points:?}");
            assert_eq!(frame.depth().get(pixel), Some(&depth), "{points:?}");
            points.rotate_left(1);
        }
    }
    Ok(())
}

#[test]
fn raising_the_cut_past_a_wall_never_hides_its_top_corner() -> Result<()> {
    // Both the narrow solid path and long spans used to overshoot the top.
    for (width, y) in [(20, 8.), (40, 3.), (49, 3.)] {
        let x = width.to_f32().ok_or(Coordinate)?;
        let wall = [[0., y, 0.], [x, 11., 0.], [x, 3., 1.]];
        for cut in [1., 1_f64.next_up(), 1.5, 1_f64.next_down()] {
            check_wall_cut_at(5., wall, (width, 3), cut >= 1., cut)?;
        }
    }
    Ok(())
}

#[test]
fn an_inclined_edge_respects_the_exact_midpoint_cut() -> Result<()> {
    let wall = [[0., 0., 1.], [7., 29., 0.], [7., 21., 1.]];
    for cut in [0.5, 0.5_f64.next_down(), 0.5_f64.next_up()] {
        check_wall_cut_at(5., wall, (7, 25), cut >= 0.5, cut)?;
    }

    // The one vertex below the plane must survive early face rejection.
    let mut vertices = wall;
    for _ in 0..3 {
        check_wall_cut_at(5., vertices, (7, 29), true, 0.5)?;
        vertices.rotate_left(1);
    }
    Ok(())
}

#[test]
fn a_nearly_edge_on_slope_does_not_snap_to_the_higher_vertex() -> Result<()> {
    let d = f32::EPSILON;
    let wall = [
        [-3., -3., -2.],
        [0., 3. * d, -2.],
        [1. + d, 1. + d, 0.5 + d / 2.],
    ];
    check_wall_cut_at(5., wall, (1, 1), true, 0.5)?;
    let narrower = [
        [-5., -5., -5.],
        [0., 3. * d, -5.],
        [1. + d, 1. + d, 0.5 + d / 2.],
    ];
    check_wall_cut_at(5., narrower, (1, 1), true, 0.5)
}

#[test]
fn a_sloping_edge_has_the_same_height_on_both_faces() -> Result<()> {
    for h in [0., 1.] {
        let mut face = [[0., 0., h], [7., 29., 0.], [7., 21., 1.]];
        for _ in 0..3 {
            for cut in [0.5, 0.5_f64.next_up(), 0.5_f64.next_down()] {
                check_wall_cut_at(5., face, (7, 25), cut >= 0.5, cut)?;
            }
            face.rotate_left(1);
        }
    }
    Ok(())
}

#[test]
fn taps_require_both_the_visible_height_and_the_front_depth() -> Result<()> {
    // B and C sit on the cut. A lies above it. A second face covers
    // the entire frame at the same depth, so depth alone is ambiguous.
    let face = [[0., 0., 1., 1.], [14., 0., 0., 3.], [14., 14., 0., 5.]];
    let mut frame = Frame::default();
    assert!(!frame.hits([0, 0], face));
    frame.begin(&Camera {
        width: 16,
        height: 16,
        cut: 0.,
        ..CAMERA
    })?;
    assert!(!frame.hits([14, 14], face));
    for (i, z) in frame.depth.iter_mut().enumerate() {
        *z = 1. + (i % 16 + i / 16).to_f32().ok_or(Coordinate)? / 7.;
    }
    for x in 0..16 {
        for y in 0..16 {
            assert_eq!(frame.hits([x, y], face), x == 14 && y <= 14, "{x} {y}");
        }
    }
    for pixel in [[16, 0], [0, 16], [usize::MAX, usize::MAX]] {
        assert!(!frame.hits(pixel, face));
    }
    let [a, b, c] = face;
    assert!(!frame.hits([14, 4], [b, b, c]));
    assert!(!frame.hits([14, 4], [a, b, [14., 14., 0., 5.001]]));
    assert!(!frame.hits([14, 4], [a, b, [14., 14., 0., 4.999]]));
    for h in [f64::NAN, f64::NEG_INFINITY, f64::INFINITY] {
        assert!(!frame.hits([14, 4], [[0., 0., h, 1.], b, c]));
        assert!(!frame.hits([14, 4], [a, [14., 0., h, 3.], c]));
        assert!(!frame.hits([14, 4], [a, b, [14., 14., h, 5.]]));
    }
    Ok(())
}

#[test]
fn edge_on_projections_have_no_pick_or_visible_area() -> Result<()> {
    let mut frame = Frame::default();
    for (extent, visible) in [
        (1e-6_f64.next_down(), false),
        (1e-6, true),
        (1e-6_f64.next_up(), true),
    ] {
        for direction in [-1., 1.] {
            frame.begin(&CAMERA)?;
            frame.triangle(&Triangle {
                left: 0,
                right: 1,
                top: 0,
                bottom: 1,
                ax: 0.,
                ay: 0.,
                bx: 1.,
                by: 0.,
                cx: 0.,
                cy: extent * direction,
                ..FACE
            })?;
            assert_eq!(frame.depth.first().is_some_and(|z| z.is_finite()), visible);
            assert_eq!(
                frame.hits(
                    [0, 0],
                    [
                        [0., 0., 1., 2.],
                        [1., 0., 1., 5.],
                        [0., extent * direction, 1., 1.]
                    ]
                ),
                visible
            );
        }
    }
    Ok(())
}

#[test]
fn short_faces_in_motion_keep_the_cut_and_slope_shading() -> Result<()> {
    let mut frame = Frame::default();
    let preview = Camera {
        detail: 10.,
        cut: 3.,
        ..WALL_CAMERA
    };
    let wall = sloping_wall(24)?;
    for (cut, top) in [(3., COLOR), (0.5, 0)] {
        frame.begin(&Camera { cut, ..preview })?;
        frame.triangle(&wall)?;
        assert_eq!(frame.color.get(2 * CAMERA.width + 24), Some(&top));
        assert_eq!(
            frame.depth().get(10 * CAMERA.width + 24),
            Some(&(8_f32 / 15.))
        );
    }

    // A one-metre drop in 24 pixels at 5 px/m still shades the preview,
    // even when the entire ramp lies below the cut.
    frame.begin(&preview)?.fill(COLOR);
    frame.triangle(&Triangle {
        right: 24,
        bx: 24.,
        hb: 0.,
        kind: 0,
        ..face_at(0., 1.)
    })?;
    assert_eq!(
        frame.color.get(CAMERA.width + 24),
        Some(&shade(COLOR, 0.95)?)
    );
    Ok(())
}

#[test]
fn moving_the_wall_and_cut_together_preserves_the_visible_rows() -> Result<()> {
    // A 75 cm wall spans twelve pixels. The cut is one row below the
    // crest, including when the base lies below the tier's zero datum.
    for base in [-1., -0.25, 0., 1.] {
        let top = base + 0.75;
        let wall = [[0., 4., top], [16., 4., top], [16., 16., base]];
        let cut = f64::from(top) - 1. / 16.;
        for row in 4..=16 {
            check_wall_cut_at(10., wall, (16, row), row >= 5, cut)?;
        }
    }
    Ok(())
}

#[test]
fn a_horizontal_projection_can_cross_the_cut_along_its_length() -> Result<()> {
    // The diagonal connects a lower left corner to an upper right one.
    // Both project to row 4, but height still increases by 1/16 m per column.
    let wall = [[16., 4., 1.], [0., 4., 0.], [0., -4., 1.]];
    for x in 0..=16 {
        check_wall_cut_at(5., wall, (x, 4), x <= 8, 0.5)?;
    }
    Ok(())
}

#[test]
fn a_level_crest_at_the_cut_has_no_single_pixel_gaps() -> Result<()> {
    // The crest starts between pixels and stays at the same elevation
    // across its full length, including heights rounded by the f32 mesh.
    let height = 0.1_f32;
    let wall = [[0.05, 2., height], [21., 2., height], [21., 10., -0.9]];
    let cut = f64::from(height);
    for x in 1..=21 {
        check_wall_cut_at(5., wall, (x, 2), true, cut)?;
        check_wall_cut_at(5., wall, (x, 2), false, cut.next_down())?;
    }
    Ok(())
}

#[test]
fn horizontal_camera_motion_preserves_cut_height_on_a_front_facing_wall() -> Result<()> {
    // The top is at y=0 and the bottom at y=32 across the entire wall.
    // A tiny pan moves the left edge by one f64 spacing at camera centre
    // x=9, while the right edge still rounds to 32 in the f32 projection.
    for left in [0., 2_f32.powi(-49)] {
        let wall = [[32., 32., -1.], [left, 0., 0.], [left, 32., -1.]];
        // The original diagonal pixels stay on or just inside this face.
        for row in 1_usize..=32 {
            let cut = -row.to_f64().ok_or(Coordinate)? / 32.;
            check_wall_cut_at(20., wall, (row, row), true, cut)?;
            check_wall_cut_at(20., wall, (row, row), false, cut.next_down())?;
        }
    }
    Ok(())
}
