use super::*;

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
fn scanline_clipping_is_conservative_under_reflection_and_vertex_exchange() -> Result<()> {
    let unit = Gradient::from_vertices(&FACE.vertices()).ok_or(Coordinate)?;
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
                    Gradient::from_vertices(&face.vertices())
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
fn a_single_pixel_at_the_clipped_tip_is_still_covered() -> Result<()> {
    // At (0, 0) the first weight is exactly -1e-6. All three projected
    // positions are representable in f32. No other pixel on this row fits.
    let mut frame = Frame::default();
    frame.begin(&Camera {
        tilt: 1.,
        rise: 0.,
        ..CAMERA
    })?;
    frame.triangle(&Triangle {
        left: 0,
        right: 32,
        top: 0,
        bottom: 16,
        ax: -1. / 16_384.,
        ay: 0.,
        bx: -1_000_001. / 16_384.,
        by: 0.,
        cx: 32.,
        cy: 16.,
        za: 0.,
        zb: 0.,
        zc: 0.,
        ha: 0.,
        hb: 0.,
        hc: 0.,
        ..FACE
    })?;
    assert_eq!(frame.finish()?.first(), Some(&COLOR));
    assert_eq!(frame.depth().first(), Some(&0.));
    Ok(())
}

#[test]
fn the_later_fragment_wins_at_a_shared_vertex_on_a_wide_face() -> Result<()> {
    // Viewed from above, the slope meets the level face at (30, 10).
    // Accumulating from x = 0 through 30 steps of 1/30 can turn the
    // equal depth there into a small negative value and hide the slope.
    let mut frame = Frame::default();
    frame.begin(&Camera {
        width: 31,
        height: 11,
        tilt: 1.,
        rise: 0.,
        stretch: 1.,
        cut: 2.,
        ..CAMERA
    })?;
    let floor = Triangle {
        left: 0,
        right: 30,
        top: 0,
        bottom: 10,
        ax: 0.,
        ay: 0.,
        bx: 30.,
        by: 0.,
        cx: 30.,
        cy: 10.,
        ha: 0.,
        hb: 0.,
        hc: 0.,
        za: 0.,
        zb: 0.,
        zc: 0.,
        solid: 0xff33_4455,
        ..FACE
    };
    frame.triangle(&floor)?;
    frame.triangle(&Triangle {
        ha: -1.,
        za: -1.,
        zb: 1.,
        zc: 1.,
        solid: COLOR,
        ..floor
    })?;
    assert_eq!(frame.finish()?.last(), Some(&COLOR));
    Ok(())
}

#[test]
fn short_spans_preserve_signed_depth_at_the_first_sample() -> Result<()> {
    // The public depth buffer exposes the sign of zero. Along the bottom
    // edge from (24, 0) to (0, 0), the first barycentric weight is -0.
    // Adding a zero horizontal offset can turn that weight into +0.
    let mut frame = Frame::default();
    // Include settled stone with visible joints as well as a preview.
    for (scale, detail) in [
        (CAMERA.scale, CAMERA.detail),
        (CAMERA.scale, 10.),
        (10., 10.),
    ] {
        for right in [23, 24] {
            frame.begin(&Camera {
                scale,
                detail,
                ..CAMERA
            })?;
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
                "span {right}, scale {scale}, detail {detail}"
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
fn long_projections_agree_on_coverage_and_picking_at_the_origin() -> Result<()> {
    let mut frame = Frame::default();
    let a = -131_072_f64;
    let step = a.abs().next_up() - a.abs();
    for (bx, by, cx, cy, expected) in [
        // C = 1.5 B. The exact weights (0, 3, -2) put the origin beyond B.
        // Rounding the two determinant products one ulp apart used to
        // paint the pixel as C even though picking rejected it.
        (0.375, 0.625, 0.5625, 0.9375, false),
        // B is the origin. Both windings meet the relative area limit
        // exactly, so a blanket rejection of large triangles would fail.
        (0., 0., -4., 4., true),
        (0., 0., 4., -4., true),
    ] {
        frame.begin(&Camera {
            width: 1,
            height: 1,
            cut: 2.5,
            ..CAMERA
        })?;
        let face = Triangle {
            top: 0,
            bottom: 0,
            left: 0,
            right: 0,
            ax: a,
            ay: a,
            bx: bx * step,
            by: by * step,
            cx: cx * step,
            cy: cy * step,
            za: 1.,
            zb: 0.,
            zc: -1.,
            hc: 0.,
            kind: 6,
            ..FACE
        };
        frame.triangle(&face)?;
        let visible = frame.depth().first().is_some_and(|x| x.is_finite());
        let picked = frame.hits(
            [0, 0],
            [
                [a, a, 1., 1.],
                [face.bx, face.by, 1., 1.],
                [face.cx, face.cy, 0., 0.],
            ],
        );
        assert_eq!(visible, expected);
        assert_eq!(picked, expected);
    }
    Ok(())
}
