use super::*;

#[test]
fn a_single_visible_corner_on_the_cut_is_pickable_in_any_vertex_order() -> Result<()> {
    let mut frame = Frame::default();
    frame.begin(&CAMERA)?;
    frame.triangle(&Triangle {
        hb: 2.,
        hc: 2.,
        ..FACE
    })?;
    // Only A survives. The picker takes absolute depths, the renderer
    // takes the depth at A followed by the two differences.
    let mut face = [[34., 9., 1., 2.], [66., 9., 2., 5.], [34., 17., 2., 1.]];
    for _ in 0..3 {
        let [a, b, c] = face;
        assert!(frame.hits([34, 9], face));
        assert!(frame.hits([34, 9], [a, c, b]));
        face.rotate_left(1);
    }
    Ok(())
}

#[test]
fn a_face_wholly_above_the_cut_cannot_claim_a_visible_corner() -> Result<()> {
    let mut frame = Frame::default();
    frame.begin(&CAMERA)?;
    frame.triangle(&FACE)?;
    // Move A one f32 step above the cut and one step down the screen.
    // (34,9) stays inside the bounds with both weights near -2.4e-7.
    // Extrapolation alone would put this hidden face below the cut.
    let y = f64::from(9_f32.next_up());
    let high = f64::from(1_f32.next_up());
    let b = [36., 8., 2., 2.];
    let c = [32., 14., 2., 2.];
    assert!(frame.hits([34, 9], [[34., y, 1., 2.], b, c]));
    assert!(!frame.hits([34, 9], [[34., y, high, 2.], b, c]));
    Ok(())
}

#[test]
fn projected_depth_tolerance_is_strict_in_both_directions() -> Result<()> {
    let mut frame = Frame::default();
    frame.begin(&CAMERA)?;
    frame.triangle(&Triangle {
        za: 0.,
        zb: 0.,
        zc: 0.,
        ..FACE
    })?;
    // One pixel along a 625-pixel edge gives (1/32)/625 = 0.00005
    // exactly at the limit, with all projected vertices representable in f32.
    for dz in [-1. / 32., 1. / 32.] {
        for (length, hit) in [(624., false), (625., false), (626., true)] {
            let face = [
                [34., 9., 1., 0.],
                [34. + length, 9., 1., dz],
                [34., 17., 1., 0.],
            ];
            assert_eq!(frame.hits([35, 9], face), hit, "{length} {dz}");
        }
    }
    Ok(())
}

#[test]
fn a_row_outside_the_frame_cannot_wrap_onto_the_first_pixel() -> Result<()> {
    // One zero-depth scanline. Size it so multiplying the row by its
    // stride before testing the bounds could alias the first pixel.
    let width = 1_usize << (usize::BITS / 3 + 1);
    let frame = Frame {
        width,
        depth: vec![0.; width],
        ..Frame::default()
    };
    let row = usize::MAX / width + 1;
    let face = |y| [[0., y, 0., 0.], [1., y, 0., 0.], [0., y + 1., 0., 0.]];
    assert!(frame.hits([0, 0], face(0.)));
    assert!(!frame.hits([0, row], face(row.to_f64().ok_or(Coordinate)?)));
    Ok(())
}
