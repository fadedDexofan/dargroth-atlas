mod lighting;
mod picking;
mod scanlines;
mod walls;

use super::*;

const CAMERA: Camera = Camera {
    width: 70,
    height: 19,
    cut: 1.,
    scale: 2.,
    detail: 2.,
    stretch: 2.,
    tilt: 0.8,
    rise: 0.6,
    cos: 0.6,
    sin: 0.8,
    x: 9.,
    y: 12.,
    ox: -1.7,
    oy: 3.1,
};
const COLOR: u32 = 0xfffd_d381;
const FACE: Triangle = Triangle {
    left: 2,
    right: 67,
    top: 1,
    bottom: 17,
    ax: 34.,
    ay: 9.,
    bx: 66.,
    by: 9.,
    cx: 34.,
    cy: 17.,
    za: 2.,
    zb: 3.,
    zc: -1.,
    ha: 1.,
    hb: 1.,
    hc: 1.,
    kind: 3,
    solid: COLOR,
};

// Move all three vertices together to preserve the 32 × 8 basis.
fn face_at(ax: f64, ay: f64) -> Triangle {
    Triangle {
        ax,
        ay,
        bx: ax + 32.,
        by: ay,
        cx: ax,
        cy: ay + 8.,
        ..FACE
    }
}

#[test]
fn invalid_frames_and_partial_spans_are_rejected() -> Result<()> {
    let mut frame = Frame::default();
    assert_eq!(frame.finish(), Err(Viewport));
    assert_eq!(frame.triangle(&FACE), Err(Viewport));
    for scale in [0., -1., f64::INFINITY, f64::NAN] {
        assert_eq!(frame.begin(&Camera { scale, ..CAMERA }), Err(Viewport));
    }
    for (width, height) in [(0, 1), (2, 0), (usize::MAX, usize::MAX)] {
        assert_eq!(
            frame.begin(&Camera {
                width,
                height,
                ..CAMERA
            }),
            Err(Viewport)
        );
    }
    frame.begin(&CAMERA)?;
    for invalid in [
        Triangle { left: 68, ..FACE },
        Triangle { top: 18, ..FACE },
        Triangle { bottom: 19, ..FACE },
        Triangle { right: 70, ..FACE },
    ] {
        assert_eq!(frame.triangle(&invalid), Err(Viewport));
    }
    assert!(frame.depth().iter().all(|&d| d == f32::NEG_INFINITY));
    assert!(frame.finish()?.iter().all(|&c| c == 0));
    Ok(())
}

#[test]
fn depth_ties_and_cut_height_apply_to_single_pixels_in_both_paths() -> Result<()> {
    let mut frame = Frame::default();
    for varying in [false, true] {
        frame.begin(&CAMERA)?;
        let first = Triangle {
            left: 69,
            right: 69,
            top: 18,
            bottom: 18,
            hb: if varying { 0. } else { 1. },
            ..face_at(69., 18.)
        };
        frame.triangle(&first)?;
        for (depth, height, color, expected) in [
            (1., 1., 8, COLOR),
            (3., 2., 9, COLOR),
            (2., 1., 10, 10),
            (3., 0., 11, 11),
        ] {
            frame.triangle(&Triangle {
                za: depth,
                ha: height,
                solid: color,
                ..first
            })?;
            assert_eq!(frame.finish()?.last(), Some(&expected));
        }
        assert_eq!(frame.depth().last(), Some(&3.));
        assert_eq!(frame.finish()?.iter().filter(|&&c| c != 0).count(), 1);
    }
    Ok(())
}

#[test]
fn ramp_rounds_to_centimetres_and_clamps_both_ends() -> Result<()> {
    let mut frame = Frame::default();
    for (value, slot) in (0_u32..).zip(frame.begin(&CAMERA)?) {
        *slot = value;
    }
    for (height, color) in [
        (-99., 0),
        (-0.006, 1999),
        (-0.004, 2000),
        (0.005, 2001),
        (3.71, 2371),
        (99., 4000),
    ] {
        assert_eq!(frame.ramp_color(height), Ok(color));
    }
    assert_eq!(frame.ramp_color(f64::NAN), Err(Coordinate));
    Ok(())
}

#[test]
fn level_and_single_slope_faces_apply_height_and_depth_independently() -> Result<()> {
    let mut frame = Frame::default();
    // At (42,13) u = 1/4, v = 1/2. The two projected depth gradients
    // differ in magnitude and sign. Height changes along only one edge.
    for (ha, hb, hc, expected) in [
        (0., 0., 0., Some(2000)),
        (1., 1., 1., Some(2100)),
        (2., 2., 2., None),
        (1., 0., 1., Some(2075)),
        (1., 1., 0., Some(2050)),
    ] {
        for (index, pixel) in (0_u32..).zip(frame.begin(&CAMERA)?) {
            *pixel = index;
        }
        frame.triangle(&Triangle {
            ha,
            hb,
            hc,
            zc: -2.,
            kind: 0,
            ..FACE
        })?;
        let index = 13 * CAMERA.width + 42;
        assert_eq!(frame.color.get(index), Some(&expected.unwrap_or_default()));
        let depth = if expected.is_some() {
            1.75
        } else {
            f32::NEG_INFINITY
        };
        assert_eq!(frame.depth().get(index), Some(&depth));
    }
    Ok(())
}

#[test]
fn rgba_capacity_is_checked_before_allocating_either_buffer() {
    // A single RGBA pixel or depth value occupies four bytes. Both buffers
    // must be addressable as individual slices on the 32-bit target.
    assert_eq!(frame_pixels(536_870_911, 1), Ok(536_870_911));
    assert_eq!(frame_pixels(32_768, 16_384), Err(Viewport));
    assert_eq!(frame_pixels(usize::MAX, 2), Err(Viewport));
    assert_eq!(frame_pixels(0, 8), Err(Viewport));
}

#[test]
fn narrow_prop_faces_keep_the_depth_test_and_partial_height_cut() -> Result<()> {
    let mut frame = Frame::default();
    for right in [25, 26, 27] {
        frame.begin(&CAMERA)?;
        for (depth, solid) in [(1., 1), (1., 2), (0., 3)] {
            frame.triangle(&Triangle {
                right,
                ha: 0.,
                hb: 2.,
                hc: 0.,
                za: depth,
                zb: 0.,
                zc: 0.,
                solid,
                kind: 6,
                ..face_at(2., 1.)
            })?;
        }
        for (index, (&color, &depth)) in frame.color.iter().zip(frame.depth()).enumerate() {
            let x = index % 70;
            let y = index / 70;
            // u=(x-2)/32, v=(y-1)/8. The height cut excludes u>1/2.
            if (2..=18).contains(&x) && y >= 1 && x + 4 * y <= 38 {
                assert_eq!((color, depth), (2, 1.));
            } else {
                assert_eq!((color, depth), (0, f32::NEG_INFINITY));
            }
        }
    }
    Ok(())
}

#[test]
fn nan_cut_is_invalid_but_infinite_cuts_show_all_or_hide_all() -> Result<()> {
    let mut frame = Frame::default();
    assert_eq!(
        frame.begin(&Camera {
            cut: f64::NAN,
            ..CAMERA
        }),
        Err(Viewport)
    );
    assert_eq!(frame.finish(), Err(Viewport));
    for cut in [f64::NEG_INFINITY, f64::INFINITY] {
        frame.begin(&Camera { cut, ..CAMERA })?;
        frame.triangle(&FACE)?;
        assert_eq!(
            frame.depth().iter().any(|z| z.is_finite()),
            cut.is_sign_positive()
        );
    }
    Ok(())
}

#[test]
fn nonfinite_vertex_heights_never_modify_the_frame() -> Result<()> {
    let mut frame = Frame::default();
    frame.begin(&CAMERA)?;
    frame.triangle(&FACE)?;
    let color = frame.color.clone();
    let depth = frame.depth().to_owned();
    for h in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        for [ha, hb, hc] in [[h, 0., 0.], [0., h, 0.], [0., 0., h], [h, h, h]] {
            for right in [14, 67] {
                let face = Triangle {
                    ha,
                    hb,
                    hc,
                    right,
                    solid: 42,
                    za: 9.,
                    ..face_at(2., FACE.ay)
                };
                assert_eq!(frame.triangle(&face), Err(Coordinate));
                assert_eq!(frame.color, color);
                assert_eq!(frame.depth(), depth);
            }
        }
    }
    Ok(())
}

#[test]
fn changing_the_cut_preserves_the_colour_of_a_visible_slope() -> Result<()> {
    // The ramp descends 2.25 m in 150 pixels. At x=107 the elevation
    // is exactly -1.605 m, halfway between two distinct colour bands.
    let mut frame = Frame::default();
    for cut in [0., 0.5, 10.] {
        let camera = Camera {
            width: 152,
            height: 16,
            x: 76.,
            y: 8.,
            tilt: 1.,
            rise: 0.,
            scale: 5.,
            detail: 5.,
            stretch: 1.,
            cut,
            ..CAMERA
        };
        for (index, slot) in (0_u32..).zip(frame.begin(&camera)?) {
            *slot = index;
        }
        frame.triangle(&Triangle {
            left: 0,
            right: 150,
            top: 8,
            bottom: 13,
            ax: 0.,
            ay: 8.,
            bx: 150.,
            by: 8.,
            cx: 0.,
            cy: 13.,
            za: 0.,
            zb: -2.25,
            zc: 0.,
            ha: 0.,
            hb: -2.25,
            hc: 0.,
            kind: 0,
            ..FACE
        })?;
        let pixel = 8 * camera.width + 107;
        assert_eq!(frame.color.get(pixel), Some(&1840), "cut {cut}");
        assert_eq!(frame.depth().get(pixel), Some(&-1.605_f32));
    }
    Ok(())
}
