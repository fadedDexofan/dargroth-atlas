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
            // A narrow slope needs the height ramp even when the whole
            // face is below the cut and no pixels are clipped by height.
            for (varying, cut) in [(false, CAMERA.cut), (true, CAMERA.cut), (true, 4.)] {
                let ramp = frame.begin(&Camera { cut, ..CAMERA })?;
                assert_eq!(ramp.len(), 4001);
                for (idx, pixel) in (0_u32..).zip(ramp) {
                    *pixel = idx;
                }
                // Invert the two test gradients to place B and C. The oracle
                // below still samples the original weights independently.
                let ax = if right == 67 { 34. } else { 14. };
                let det = ux * vy - uy * vx;
                let face = Triangle {
                    right,
                    ax,
                    bx: ax + 32. * vy / det,
                    by: FACE.ay - 8. * vx / det,
                    cx: ax - 32. * uy / det,
                    cy: FACE.ay + 8. * ux / det,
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
                        && height <= cut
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
            // A one-metre drop over 0.96 m produces a 0.75 light factor.
            bx: 22. + 0.96 * scale,
            hb: if kind == 0 { 0. } else { 1. },
            kind,
            ..face_at(22., 8.)
        };
        let actual = Gradient::new(&face.vertices())
            .ok_or(Coordinate)?
            .slant(&face, scale);
        assert_eq!(actual, slant);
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

#[test]
fn scanline_clipping_is_conservative_under_reflection_and_vertex_exchange() -> Result<()> {
    let unit = Gradient::new(&FACE.vertices()).ok_or(Coordinate)?;
    // At 32 pixels per barycentric unit, an edge at x = 8 expands to
    // 7.999968 under the raster tolerance. Round *out* to the adjacent
    // pixel, then let the sample test decide coverage. Reflect about x = 20.
    for (u, v, ux, vx, first, last) in [
        (-0.25, 0.25, 1., 0., 7., 33.),
        (-0.50, 0.75, 1., 0., 15., 25.),
        (-0.25, 0.75, 1., -1., 7., 25.),
        (-0.25, 0.00, 1., 1., 7., 21.),
        (0.125, 0.25, 1., 0., 0., 21.),
        (-1e-6, 0.25, -1., 0., 0., 0.),
        // A horizontal component may be -0 when the winding flips.
        // A parallel edge cannot remove an otherwise covered scanline.
        (0.25, 0.25, -0., 1., 0., 17.),
    ] {
        for (a, b, da, db) in [(u, v, ux / 32., vx / 32.), (v, u, vx / 32., ux / 32.)] {
            let face = Gradient {
                ux: da,
                vx: db,
                ..unit
            };
            assert_eq!(face.span(40, a, b), Some((first, last)));
            // A non-dyadic tangent is exact at the origin only.
            if last > 0. {
                let reflected = Gradient {
                    ux: -da,
                    vx: -db,
                    ..unit
                };
                assert_eq!(
                    reflected.span(40, a + da * 40., b + db * 40.),
                    Some((40. - last, 40. - first))
                );
            }
        }
    }
    // On an edge with constant u + v the left endpoint lies exactly at
    // the inclusive tolerance. Subtracting u and then v from the tolerance
    // instead rounds slightly below zero, so division by a zero sum is unsafe.
    let parallel = Gradient {
        ux: -1. / 32.,
        vx: 1. / 32.,
        ..unit
    };
    assert_eq!(parallel.span(40, 1., 1e-6), Some((0., 33.)));

    // The short-span path scans directly. The long-span path can discard
    // this row because the first possible intersection lies at x = 32.
    assert_eq!(unit.span(24, -1., 0.), Some((0., 24.)));
    assert_eq!(unit.span(25, -1., 0.), None);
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
            Gradient::new(&face.vertices())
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
fn rgba_capacity_is_checked_before_allocating_either_buffer() {
    // A single RGBA pixel or depth value occupies four bytes. Both buffers
    // must be addressable as individual slices on the 32-bit target.
    assert_eq!(frame_pixels(536_870_911, 1), Ok(536_870_911));
    assert_eq!(frame_pixels(32_768, 16_384), Err(Viewport));
    assert_eq!(frame_pixels(usize::MAX, 2), Err(Viewport));
    assert_eq!(frame_pixels(0, 8), Err(Viewport));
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
fn both_pixel_paths_include_each_edge_up_to_its_tolerance() -> Result<()> {
    let mut frame = Frame::default();
    let camera = Camera {
        width: 1,
        height: 1,
        cut: 9.,
        ..CAMERA
    };
    for hb in [1., 2.] {
        for (u, v, inside) in [
            (-1e-6, 0.25, true),
            ((-1e-6_f64).next_down(), 0.25, false),
            (0.25, -1e-6, true),
            (0.25, (-1e-6_f64).next_down(), false),
            (1.000_001, 0., true),
            (1.000_001_f64.next_up(), 0., false),
            (0.25, f64::NAN, false),
            (f64::NAN, 0.25, false),
        ] {
            // A unit span rounds 1 + 1e-6 back below the edge on subtraction.
            // A 1000-pixel basis preserves both neighbours of each boundary.
            let ax = -1000. * u;
            let ay = -1000. * v;
            let face = Triangle {
                left: 0,
                right: 0,
                top: 0,
                bottom: 0,
                ax,
                ay,
                bx: ax + 1000.,
                by: ay,
                cx: ax,
                cy: ay + 1000.,
                hb,
                ..FACE
            };
            assert_eq!(Triangle::inside(u, v), inside);
            if u.is_finite() && v.is_finite() {
                assert_eq!(
                    Gradient::new(&face.vertices())
                        .ok_or(Coordinate)?
                        .start(-ax, -ay),
                    [u, v]
                );
            }
            frame.begin(&camera)?;
            frame.triangle(&face)?;
            assert_eq!(frame.finish()?, &[if inside { COLOR } else { 0 }]);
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

#[test]
fn short_spans_preserve_signed_depth_at_the_first_sample() -> Result<()> {
    // The public depth buffer exposes the sign of zero. Along the bottom
    // edge from (24, 0) to (0, 0), the first barycentric weight is -0.
    // Adding a zero horizontal offset can turn that weight into +0.
    let mut frame = Frame::default();
    for detail in [CAMERA.detail, 10.] {
        for right in [23, 24] {
            frame.begin(&Camera { detail, ..CAMERA })?;
            frame.triangle(&Triangle {
                left: 0,
                right,
                top: 0,
                bottom: 0,
                ax: 24.,
                ay: 0.,
                bx: 24.,
                by: -1.,
                cx: 0.,
                // With negative winding this gives ux = +0, preserving u = -0.
                cy: -0.,
                za: -0.,
                zb: 1.,
                zc: -0.,
                ..FACE
            })?;
            let first = frame.depth().first().ok_or(Buffer)?;
            assert_eq!(
                first.to_bits(),
                (-0_f32).to_bits(),
                "span {right}, detail {detail}"
            );
        }
    }
    Ok(())
}

#[test]
fn level_stone_matches_row_at_a_time_for_each_material_and_zoom() -> Result<()> {
    let mut full = Frame::default();
    let mut rows = Frame::default();
    for scale in [7., 7.01, 17., 48.] {
        for kind in [0, 3, 4] {
            for (right, top, bottom) in [
                (9, 1, 4),
                (10, 1, 3),
                (10, 1, 4),
                (26, 1, 17),
                (67, 1, 17),
                (10, 0, 3),
            ] {
                let camera = Camera {
                    scale,
                    detail: scale,
                    ..CAMERA
                };
                full.begin(&camera)?.fill(COLOR);
                rows.begin(&camera)?.fill(COLOR);
                let face = Triangle {
                    right,
                    top,
                    bottom,
                    kind,
                    ..face_at(2., top.to_f64().ok_or(Coordinate)?)
                };
                full.triangle(&face)?;
                for y in top..=bottom {
                    rows.triangle(&Triangle {
                        top: y,
                        bottom: y,
                        ..face
                    })?;
                }
                assert_eq!(full.depth(), rows.depth());
                assert_eq!(full.color, rows.color);
                assert_eq!(full.finish()?, rows.finish()?);
            }
        }
    }
    Ok(())
}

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
fn an_oblique_face_keeps_the_viewport_corner_in_both_windings() -> Result<()> {
    // A(1.25,1.25), B(11.5,9.25), C(0,0). The projected position of
    // the floor corner is exact but its computed weight rounds below one.
    let mut frame = Frame::default();
    let face = Triangle {
        left: 0,
        right: 11,
        top: 0,
        bottom: 9,
        ax: 1.25,
        ay: 1.25,
        bx: 11.5,
        by: 9.25,
        cx: 0.,
        cy: 0.,
        hc: 0.,
        kind: 2,
        ..FACE
    };
    let reverse = Triangle {
        bx: face.cx,
        by: face.cy,
        cx: face.bx,
        cy: face.by,
        hb: face.hc,
        hc: face.hb,
        zb: face.zc,
        zc: face.zb,
        ..face
    };
    for triangle in [&face, &reverse] {
        frame.begin(&Camera { cut: 0., ..CAMERA })?;
        frame.triangle(triangle)?;
        assert_eq!(frame.color.first(), Some(&COLOR));
        assert_eq!(frame.depth().first(), Some(&1.));
        assert_eq!(frame.depth().iter().filter(|z| z.is_finite()).count(), 1);
    }
    Ok(())
}

#[test]
fn edge_coverage_does_not_extend_the_height_cut() -> Result<()> {
    // The raster's inclusion rule accepts v=-1e-7 beside A. Its interpolated
    // height is positive even though none of the vertices is above zero.
    let mut frame = Frame::default();
    frame.begin(&Camera { cut: 0., ..CAMERA })?;
    frame.triangle(&Triangle {
        left: 0,
        right: 23,
        top: 0,
        bottom: 7,
        ax: 23.,
        ay: 0.,
        bx: 0.,
        by: 23. * 7e-7,
        cx: 23.,
        cy: 7.,
        ha: 0.,
        hb: 0.,
        hc: -1.,
        kind: 6,
        ..FACE
    })?;
    assert_eq!(frame.color.get(22), Some(&0));
    assert_eq!(frame.color.get(23), Some(&COLOR));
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
