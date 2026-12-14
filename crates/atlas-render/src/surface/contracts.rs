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
    ux: 0.03125,
    uy: 0.,
    vx: 0.,
    vy: 0.125,
    za: 2.,
    zb: 3.,
    zc: -1.,
    ha: 1.,
    hb: 1.,
    hc: 1.,
    kind: 3,
    solid: COLOR,
    slant: 1.,
};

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
            ax: 69.,
            ay: 18.,
            left: 69,
            right: 69,
            top: 18,
            bottom: 18,
            hb: if varying { 0. } else { 1. },
            ..FACE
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
fn clipped_scanlines_match_direct_barycentric_sampling() -> Result<()> {
    let mut frame = Frame::default();
    // Dyadic coordinates make the independent per-pixel oracle exact.
    // Include narrow spans and all signs of the horizontal gradients.
    for (ux, uy, vx, vy) in [
        (1., 0., 0., 1.),
        (-1., 0., 0., -1.),
        (0., 1., 1., 0.),
        (0., 1., -1., 0.),
        (1., 1., 1., -1.),
        (-1., 1., -1., -1.),
        (1., 1., -1., 1.),
        (-1., 1., 1., 1.),
    ] {
        for right in [26, 27, 67] {
            for varying in [false, true] {
                let ramp = frame.begin(&CAMERA)?;
                assert_eq!(ramp.len(), 4001);
                for (idx, pixel) in (0_u32..).zip(ramp) {
                    *pixel = idx;
                }
                let face = Triangle {
                    right,
                    ax: if right == 67 { 34. } else { 14. },
                    ux: ux / 32.,
                    uy: uy / 8.,
                    vx: vx / 32.,
                    vy: vy / 8.,
                    kind: 0,
                    hb: if varying { 3. } else { 1. },
                    hc: if varying { -1. } else { 1. },
                    ..FACE
                };
                frame.triangle(&face)?;
                let pixels = frame.finish()?.to_vec();
                assert_eq!(pixels.len(), 70 * 19);
                assert_eq!(frame.depth().len(), pixels.len());
                for (i, (&rgb, &z)) in pixels.iter().zip(frame.depth()).enumerate() {
                    let x = i % 70;
                    let y = i / 70;
                    let dx = x.to_f64().ok_or(Coordinate)? - face.ax;
                    let dy = y.to_f64().ok_or(Coordinate)? - face.ay;
                    let u = (dx * ux + 4. * dy * uy) / 32.;
                    let v = (dx * vx + 4. * dy * vy) / 32.;
                    let height = if varying { 1. + 2. * (u - v) } else { 1. };
                    if (2..=right).contains(&x)
                        && (1..=17).contains(&y)
                        && u >= 0.
                        && v >= 0.
                        && u + v <= 1.
                        && height <= 1.
                    {
                        assert_eq!(
                            rgb,
                            (2000. + height * 100.).round().to_u32().ok_or(Coordinate)?
                        );
                        assert_eq!(f64::from(z).to_bits(), (2. + 3. * u - v).to_bits());
                    } else {
                        assert_eq!((rgb, z), (0, f32::NEG_INFINITY));
                    }
                }
            }
        }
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
fn rotated_stone_joints_only_appear_at_rest() -> Result<()> {
    let mut frame = Frame::default();
    frame.begin(&Camera {
        scale: 10.,
        detail: 10.,
        ..CAMERA
    })?;
    // One and two metre stone blocks. At (21,60) the projected point
    // is (3.052,5.164), on a one metre joint but inside a two metre tile.
    for (x, y, small, large) in [
        (12., 9., 1., 0.99),
        (1., 2., 0.85, 0.85),
        (63., 15., 0.995, 0.99),
        (22., 8., 0.975, 0.99),
        (21., 60., 0.85, 0.985),
        (33., 13., 0.85, 0.85),
    ] {
        assert_eq!(
            [frame.joint(x, y, 2., 1.)?, frame.joint(x, y, 2., 2.)?],
            [small, large]
        );
    }
    for (scale, detail, kind, slant, factor) in [
        (10., 10., 3, 1., 0.975),
        (10., 10., 4, 1., 0.99),
        (10., 10., 0, 0.75, 0.99 * 0.75),
        (10., 10., 2, 1., 1.),
        (7., 7., 3, 1., 1.),
        (5., 10., 3, 1., 1.),
        (5., 10., 0, 0.75, 0.75),
    ] {
        frame
            .begin(&Camera {
                scale,
                detail,
                ..CAMERA
            })?
            .fill(COLOR);
        let face = Triangle {
            left: 22,
            right: 22,
            top: 8,
            bottom: 8,
            ax: 22.,
            ay: 8.,
            kind,
            slant,
            ..FACE
        };
        frame.triangle(&face)?;
        assert_eq!(frame.color.get(8 * 70 + 22), Some(&shade(COLOR, factor)?));
    }
    Ok(())
}

#[test]
fn contact_shadows_use_world_heights_and_skip_missing_neighbors() -> Result<()> {
    let mut frame = Frame::default();
    // At ten pixels per metre the three taps lie one, three and seven
    // pixels away. A horizontal tap removes 7.5% and a vertical one 9%.
    for (left, above, expected) in [
        (0., 0., COLOR),
        (1., 0., 0xffea_c377),
        (0., 1., 0xffe6_c075),
        (1., 1., 0xffd3_b06b),
        (f32::NEG_INFINITY, 0., 0xffca_a867),
        (0., f32::NEG_INFINITY, 0xffca_a867),
    ] {
        for offset in [1, 2, 3, 4, 6, 7, 8] {
            frame.begin(&Camera {
                scale: 10.,
                detail: 10.,
                ..CAMERA
            })?;
            frame.color.fill(COLOR);
            frame.depth.fill(0.);
            let index = 70 * 10 + 10;
            *frame.depth.get_mut(index - offset).ok_or(Buffer)? = left;
            *frame.depth.get_mut(index - offset * 70).ok_or(Buffer)? = above;
            let edge = !left.is_finite() || !above.is_finite();
            let sampled = if edge {
                offset == 1
            } else {
                matches!(offset, 1 | 3 | 7)
            };
            let output = frame.finish()?;
            assert_eq!(
                output.get(index),
                Some(&if sampled { expected } else { COLOR })
            );
            assert_eq!(output.first(), Some(&COLOR));
        }
    }
    Ok(())
}

#[test]
fn stone_edge_distance_is_symmetric_at_half_blocks() {
    for half_steps in -512..=512 {
        for offset in [0., 0.001, -0.001, 0.375] {
            let t = f64::from(half_steps) * 0.5 + offset;
            assert_eq!(
                (t - t.round()).abs().to_bits(),
                (t - t.round_ties_even()).abs().to_bits()
            );
        }
    }
}
