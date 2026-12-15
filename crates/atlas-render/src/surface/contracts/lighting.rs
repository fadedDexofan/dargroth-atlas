use super::*;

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
            // A one-metre drop over 0.96 m produces a 0.75 light factor.
            bx: 22. + 0.96 * scale,
            hb: if kind == 0 { 0. } else { 1. },
            kind,
            ..face_at(22., 8.)
        };
        let actual = Gradient::from_vertices(&face.vertices())
            .ok_or(Coordinate)?
            .slant(&face, scale);
        assert_eq!(actual, slant);
        frame.triangle(&face)?;
        assert_eq!(frame.color.get(8 * 70 + 22), Some(&shade(COLOR, factor)?));
    }
    Ok(())
}

#[test]
fn preview_shades_a_ramp_equally_in_both_directions() -> Result<()> {
    let mut frame = Frame::default();
    // From above the ramp rises 2 m across 32 pixels at 8 px/m.
    // Both sloping sides contribute to the horizontal gradient of 0.5.
    for (bx, cx) in [(18., 50.), (50., 18.)] {
        frame
            .begin(&Camera {
                scale: 8.,
                detail: 10.,
                tilt: 1.,
                rise: 0.,
                cut: 2.,
                ..CAMERA
            })?
            .fill(COLOR);
        frame.triangle(&Triangle {
            kind: 0,
            bx,
            by: 17.,
            cx,
            hb: 0.,
            hc: 2.,
            zb: -2.,
            zc: 2.,
            ..FACE
        })?;
        // The material pass applies 1 - 0.24 × 0.5 before contact shadows.
        assert_eq!(
            frame.color.get(13 * CAMERA.width + 34),
            Some(&shade(COLOR, 0.88)?)
        );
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

#[test]
fn stone_joints_and_slope_shading_follow_the_gpu_detail_thresholds() -> Result<()> {
    let mut frame = Frame::default();
    // The material pass in relief-gpu.js uses a strict 0.65 pixel band.
    frame.begin(&Camera {
        scale: 8.,
        detail: 8.,
        x: 0.,
        y: 0.,
        ox: 0.,
        oy: 0.,
        cos: 1.,
        sin: 0.,
        tilt: 1.,
        rise: 0.,
        ..CAMERA
    })?;
    for block in [1., 2.] {
        // Two joints meet at (2 m, 2 m). Their intersection is still grout.
        assert_eq!(frame.joint(16., 16., 0., block), Ok(0.85));
        assert_eq!(frame.joint(0.65, 2., 0., block), Ok(1.));
        assert_eq!(frame.joint(2., 0.65_f64.next_down(), 0., block), Ok(0.85));
    }
    for (scale, expected) in [(7., COLOR), (6., shade(COLOR, 0.8)?)] {
        frame
            .begin(&Camera {
                scale,
                detail: 7.,
                ..CAMERA
            })?
            .fill(COLOR);
        let face = Triangle {
            kind: 0,
            // A one-metre drop over 1.2 m gives the same 0.8 factor at both zooms.
            bx: FACE.ax + 1.2 * scale,
            hb: 0.,
            ..FACE
        };
        assert_eq!(
            Gradient::from_vertices(&face.vertices())
                .ok_or(Coordinate)?
                .slant(&face, scale),
            0.8
        );
        frame.triangle(&face)?;
        assert_eq!(frame.color.get(9 * CAMERA.width + 34), Some(&expected));
    }
    Ok(())
}

#[test]
fn contact_occlusion_starts_strictly_above_the_projected_height_gap() -> Result<()> {
    let mut frame = Frame::default();
    let index = CAMERA.width * CAMERA.height - 1;
    // Exercise both the clipped border and the last interior pixel.
    for pixel in [CAMERA.width + 1, index] {
        // At a one-pixel offset and scale 8 the threshold is stretch/10
        // plus 0.34/8. A quarter-depth step contributes 0.2 horizontally,
        // and another 0.075 vertically.
        for (offset, stretch, shadow) in
            [(1, 1.575, 0xffea_c377), (CAMERA.width, 2.325, 0xffe6_c075)]
        {
            for (depth, expected) in [
                (2.25_f32.next_down(), COLOR),
                (2.25, COLOR),
                (2.25_f32.next_up(), shadow),
            ] {
                frame.begin(&Camera {
                    scale: 8.,
                    detail: 8.,
                    stretch,
                    ..CAMERA
                })?;
                frame.color.fill(COLOR);
                frame.depth.fill(0.);
                *frame.depth.get_mut(pixel).ok_or(Buffer)? = 2.;
                *frame.depth.get_mut(pixel - offset).ok_or(Buffer)? = depth;
                assert_eq!(frame.finish()?.get(pixel), Some(&expected));
            }
        }
    }
    // At the detail cutoff even a tall discontinuity casts no shadow.
    frame.begin(&Camera {
        scale: 3.,
        detail: 3.,
        ..CAMERA
    })?;
    frame.depth.fill(0.);
    frame.color.fill(COLOR);
    *frame.depth.get_mut(index - 1).ok_or(Buffer)? = 5.;
    assert_eq!(frame.finish()?.last(), Some(&COLOR));
    Ok(())
}

#[test]
fn unoccluded_pixel_keeps_the_supplied_palette_word() -> Result<()> {
    // The shadow pass starts above detail 3. A one-pixel frame has no
    // neighbours, so enabling it must preserve the entire RGBA entry.
    let mut frame = Frame::default();
    let triangle = Triangle {
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
        kind: 0,
        ..face_at(0., 0.)
    };
    for detail in [3., 4.] {
        let camera = Camera {
            width: 1,
            height: 1,
            scale: detail,
            detail,
            ..CAMERA
        };
        for alpha in u8::MIN..=u8::MAX {
            let rgba = u32::from_le_bytes([37, 81, 193, alpha]);
            *frame.begin(&camera)?.get_mut(2100).ok_or(Buffer)? = rgba;
            frame.triangle(&triangle)?;
            assert_eq!(frame.finish()?, &[rgba]);
        }
    }
    Ok(())
}

#[test]
fn flat_interior_preserves_alpha_with_all_shadow_taps_present() -> Result<()> {
    let mut frame = Frame::default();
    frame.begin(&Camera {
        width: 8,
        height: 8,
        scale: 4.,
        detail: 4.,
        ..CAMERA
    })?;
    frame.depth.fill(1.);
    for alpha in u8::MIN..=u8::MAX {
        let rgba = u32::from_le_bytes([37, 81, 193, alpha]);
        frame.color.fill(rgba);
        assert_eq!(frame.finish()?, &[rgba; 64]);
    }
    Ok(())
}

#[test]
fn contact_shadows_match_scalar_taps_at_borders_and_interior() -> Result<()> {
    let mut frame = Frame::default();
    for (width, height) in [(1, 1), (3, 61), (65, 2), (101, 78)] {
        for (scale, radius, middle) in [(2., 2, 1), (5., 4, 2), (10., 7, 3), (80., 28, 10)] {
            let camera = Camera {
                width,
                height,
                scale,
                detail: 80.,
                ..CAMERA
            };
            frame.begin(&camera)?;
            frame.color.fill(COLOR);
            for (i, z) in frame.depth.iter_mut().enumerate() {
                if i % 13 != 0 {
                    *z = (i.wrapping_mul(31) % 23).to_f32().ok_or(Coordinate)? * 0.31;
                }
            }
            let mut expected = frame.color.clone();
            for (i, color) in expected.iter_mut().enumerate() {
                let center = *frame.depth.get(i).ok_or(Buffer)?;
                if !center.is_finite() {
                    continue;
                }
                let x = i % width;
                let y = i / width;
                let mut factor = 1.;
                let mut edge = false;
                for d in [1_usize, middle, radius] {
                    let distance = d.to_f64().ok_or(Coordinate)? / scale;
                    let delta = camera.stretch * 0.1 + distance * 0.34;
                    for (inside, offset, rise, amount) in [
                        (x >= d, d, 0., 0.075),
                        (y >= d, d * width, distance * camera.rise, 0.09),
                    ] {
                        if !inside {
                            continue;
                        }
                        let sample = *frame.depth.get(i - offset).ok_or(Buffer)?;
                        if (f64::from(sample) - f64::from(center)) * camera.tilt + rise > delta {
                            factor -= amount;
                        }
                        edge |= d == 1 && sample == f32::NEG_INFINITY;
                    }
                }
                if x > 0 && y > 0 && edge {
                    factor *= 0.8;
                }
                if factor < 1. {
                    *color = shade(COLOR, factor)?;
                }
            }
            assert_eq!(frame.finish()?, expected);
        }
    }
    Ok(())
}

#[test]
fn shadow_pairs_keep_all_six_contributions_in_order() -> Result<()> {
    // At 10 px/m the last pixel of this 8×8 frame sees every tap.
    // Exercise all 3^6 combinations of level, raised and missing neighbors.
    let camera = Camera {
        width: 8,
        height: 8,
        scale: 10.,
        detail: 10.,
        tilt: 1.,
        rise: 0.,
        ..CAMERA
    };
    let rgb = 0xffc8_6428;
    let mut frame = Frame::default();
    for pattern in 0..3_u32.pow(6) {
        frame.begin(&camera)?;
        frame.color.fill(rgb);
        frame.depth.fill(0.);
        let mut states = pattern;
        let mut edge = false;
        let mut factor = 1.;
        for radius in [1, 3, 7] {
            for (stride, amount) in [(1, 0.075), (8, 0.09)] {
                let depth = frame.depth.get_mut(63 - radius * stride).ok_or(Buffer)?;
                if states % 3 == 1 {
                    *depth = 1.;
                    factor -= amount;
                } else if states % 3 == 2 {
                    *depth = f32::NEG_INFINITY;
                    edge |= radius == 1;
                }
                states /= 3;
            }
        }
        let expected = shade(rgb, if edge { factor * 0.8 } else { factor })?;
        assert_eq!(frame.finish()?.last(), Some(&expected), "pattern {pattern}");
    }
    Ok(())
}

#[test]
fn interior_shadow_requires_a_strict_height_difference_after_projection() -> Result<()> {
    // At half tilt, a depth difference of two is exactly one metre.
    // The upper row gets an additional half metre from the camera rise.
    for (left, above, factor) in [(5., 4., 1.), (5.25, 4., 0.925), (5., 4.25, 0.91)] {
        let line = [3., 3., left, 3.];
        let previous = [3., 3., 3., above];
        let mut colors = [COLOR];
        let flat = [3.; 4];
        let taps: [ShadowPair<'_>; 3] = [
            (1, Some(&previous), 1., 0.5),
            (2, Some(&flat), 2., 1.),
            (3, Some(&flat), 3., 1.5),
        ];
        shade_interior(&line, &mut colors, taps, 0.5)?;
        assert_eq!(colors, [shade(COLOR, factor)?]);
    }
    Ok(())
}
