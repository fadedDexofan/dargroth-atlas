use super::*;

const HEADER: [f64; 10] = [192., 160., 145., 110., 40., 0., 0., 1., 0., 1.];

fn markers(header: [f64; 10], rows: &[f64]) -> Vec<f64> {
    let mut input = header.to_vec();
    for n in 0..32 {
        let angle = f64::from(n) * 2.4;
        input.extend([angle.cos(), angle.sin()]);
    }
    input.extend(rows);
    input
}

#[test]
fn sentinel_cells_never_accept_points() -> Result<()> {
    let mut grid = Grid::default();
    for (width, height) in [(64., 96.), (31., 32.), (32., 31.), (0., 0.)] {
        grid.reset(width, height)?;
        assert_eq!(None, grid.index([width + CELL, height]));
        assert_eq!(None, grid.index([width, height + CELL]));
        grid.insert([width, height])?;
        assert_eq!(
            Some(0),
            grid.first(&[[width, height]], [width, height], CELL)
        );
    }
    Ok(())
}

#[test]
fn rotation_scale_and_sign_decode_groups_in_input_order() -> Result<()> {
    let mut layout = Layout::default();
    let mut header = HEADER;
    header[5] = 90.;
    header[6] = 80.;
    header[7] = 0.6;
    header[8] = 0.8;
    header[9] = 2.;
    let input = markers(
        header,
        &[
            200., 200., 0., 5., 10., 7., 6., 11., 3., 15., -10., 4., 15., -10., 7.,
        ],
    );
    let expected = [
        [1., 0., 80., 100., 80., 60.],
        [2., 0., 79.6, 102.8, 79.6, 102.8],
        [3., -2., 124., 92., 124., 92.],
        [4., 1., 124., 92., 124., 92.],
    ];
    for _ in 0..2 {
        assert_eq!(layout.run(&input, 5, 0)?, expected);
        assert_eq!(layout.placements(), expected);
    }
    Ok(())
}

#[test]
fn input_validation_and_reuse() -> Result<()> {
    let mut layout = Layout::default();
    let input = markers(HEADER, &[40., 50., 0., 30., 40., 90., 120., 70., 90.]);
    for len in [0, 9, 10, 73, 74, 76, 77, 78, 80, 81, 82] {
        assert_eq!(
            Err(Buffer),
            layout.run(input.get(..len).ok_or(Buffer)?, 1, 1)
        );
    }
    assert_eq!(Err(Buffer), layout.run(&input, usize::MAX, 0));
    assert_eq!(Err(Buffer), layout.run(&input, 1, usize::MAX));
    for bad in [-1., 65537., f64::NAN, f64::INFINITY] {
        let mut header = HEADER;
        header[1] = bad;
        assert_eq!(Err(Viewport), layout.run(&markers(header, &[]), 0, 0));
    }
    assert_eq!(layout.run(&input, 1, 1)?, [[0., 0., 40., 50., 70., 50.]]);
    Ok(())
}

#[test]
fn controls_and_reservations_move_only_overlapping_labels() -> Result<()> {
    let mut layout = Layout::default();
    for x in [49., 50., 55., 60., 61.] {
        for y in [64., 65., 75., 85., 86.] {
            let input = markers(HEADER, &[x, y, 0., 50., 60., 65., 85.]);
            let overlaps = (50.0..=60.).contains(&x) && (65.0..=85.).contains(&y);
            let label = if overlaps { x + 30. } else { x };
            let code = if overlaps { 0. } else { -1. };
            assert_eq!(layout.run(&input, 1, 0)?, [[0., code, x, y, label, y]]);
        }
    }
    for (x, y, moved) in [
        (12., 12., false),
        (11., 12., true),
        (179., 100., false),
        (145., 111., false),
        (146., 110., false),
        (146., 111., true),
        (180., 50., true),
        (70., 148., true),
        (50., 11., true),
    ] {
        let input = markers(HEADER, &[x, y, 0.]);
        let [row] = layout.run(&input, 1, 0)? else {
            return Err(Buffer);
        };
        assert_eq!(row[1] >= 0., moved, "{x}, {y}");
    }
    for (delta, label) in [(29., 100.), (30., 70.), (31., 70.)] {
        let input = markers(HEADER, &[70., 70., 0., 70. - delta, 70.]);
        let [row] = layout.run(&input, 1, 1)? else {
            return Err(Buffer);
        };
        assert_eq!([row[4], row[5]], [label, 70.]);
    }
    Ok(())
}

#[test]
fn spiral_expands_around_reserved_center_and_avoids_connectors() -> Result<()> {
    let mut layout = Layout::default();
    let input = markers(HEADER, &[80., 80., 0., 45., 115., 45., 115.]);
    assert_eq!(
        layout.run(&input, 1, 0)?,
        [[
            0.,
            0.,
            80.,
            80.,
            80. + 46. * 24_f64.cos(),
            80. + 46. * 24_f64.sin()
        ]]
    );
    let input = markers(HEADER, &[60., 100., 7., 60., 60., 0., 60., 100., 2.]);
    assert_eq!(
        layout.run(&input, 3, 0)?,
        [
            [0., 0., 60., 100., 60., 60.],
            [1., -2., 60., 60., 90., 60.],
            [2., 0., 60., 100., 60., 100.],
        ]
    );
    Ok(())
}

#[test]
fn inaccessible_spiral_falls_back_to_a_nearby_group_only() -> Result<()> {
    let mut layout = Layout::default();
    for (x, expected) in [(51., 2), (79., 2), (99., 2), (100., 1)] {
        let mut input = markers(HEADER, &[20., 80., 2., x, 80., 0., x + 1., 80.]);
        for direction in input.get_mut(10..74).ok_or(Buffer)?.as_chunks_mut::<2>().0 {
            *direction = [0., 1.];
        }
        // Reserve the anchor and the spiral's last valid direction.
        input.extend([x, 130.]);
        let rows = layout.run(&input, 2, 2)?;
        assert_eq!(rows.len(), expected);
        if let [_, row] = rows {
            assert_eq!(*row, [1., 0., x, 80., x, 158.]);
        }
    }
    Ok(())
}

// The direction table is caller-owned. Force the first 31 directions into
// a reserved corridor to exercise the final attempt independently.
fn crowded(x: f64, y: f64, last: [f64; 2]) -> Result<Vec<f64>> {
    let first_x = if x < 96. { x + 35. } else { x - 35. };
    let first_y = if y < 80. { y + 35. } else { y - 35. };
    let mut header = HEADER;
    header[2] = 192.;
    let mut input = markers(
        header,
        &[
            first_x,
            first_y,
            0.,
            x,
            y,
            0.,
            x,
            y,
            x - last[1] * 50.,
            y + last[0] * 50.,
        ],
    );
    for direction in input.get_mut(10..74).ok_or(Buffer)?.as_chunks_mut::<2>().0 {
        *direction = [-last[1], last[0]];
    }
    input.get_mut(72..74).ok_or(Buffer)?.copy_from_slice(&last);
    Ok(input)
}

#[test]
fn last_spiral_attempt_accepts_the_margin_but_never_outside_or_reserved() -> Result<()> {
    let mut layout = Layout::default();
    for (x, y, direction) in [
        (90., 80., [-1., 0.]),
        (102., 80., [1., 0.]),
        (90., 90., [0., -1.]),
        (90., 70., [0., 1.]),
    ] {
        for delta in [-1., 0., 1.] {
            let [dx, dy] = direction;
            let input = crowded(x + dx * delta, y + dy * delta, direction)?;
            let [_, row] = layout.run(&input, 2, 2)? else {
                return Err(Buffer);
            };
            assert_eq!([row[1]], [f64::from(delta <= 0.)]);
            assert_eq!(
                [row[4], row[5]],
                [x + dx * (78. + delta), y + dy * (78. + delta)]
            );
        }
        let mut input = crowded(x, y, direction)?;
        input.extend([x + direction[0] * 78., y + direction[1] * 78.]);
        let [_, row] = layout.run(&input, 2, 3)? else {
            return Err(Buffer);
        };
        assert_eq!([row[1]], [0.]);
    }
    Ok(())
}

#[test]
fn only_accessible_anchors_can_join_a_group_after_the_last_attempt() -> Result<()> {
    let mut layout = Layout::default();
    for delta in [-1., 0., 1.] {
        for (x, y) in [
            (12. - delta, 80.),
            (180. + delta, 80.),
            (70., 12. - delta),
            (70., 148. + delta),
        ] {
            let mut input = crowded(x, y, [0., -1.])?;
            // Block just the last label, then the anchor itself.
            input.extend([x - 1., x + 1., y - 79., y - 77.]);
            assert_eq!(
                layout.run(&input, 2, 2)?.len(),
                if delta > 0. { 1 } else { 2 }
            );
            input.extend([x - 1., x + 1., y - 1., y + 1.]);
            assert_eq!(layout.run(&input, 2, 2)?.len(), 1);
        }
    }
    Ok(())
}

#[test]
fn single_axis_offscreen_anchors_never_join_a_visible_edge_group() -> Result<()> {
    let mut layout = Layout::default();
    for ([x, y], [outside_x, outside_y]) in [
        ([15., 60.], [-1., 60.]),
        ([177., 60.], [193., 60.]),
        ([60., 15.], [60., -1.]),
        ([60., 145.], [60., 161.]),
    ] {
        let input = markers(HEADER, &[x, y, 0., outside_x, outside_y, 0.]);
        assert_eq!(layout.run(&input, 2, 0)?, [[0., -1., x, y, x, y]]);
    }
    Ok(())
}

#[test]
fn marker_priority_crosses_cell_boundaries_only_inside_the_group_radius() -> Result<()> {
    let mut layout = Layout::default();
    // The grid visits the closer anchor first, but the other has higher priority.
    for (edge, group) in [(89_f64.next_down(), 0.), (89., 1.), (89_f64.next_up(), 1.)] {
        for anchors in [[edge, 64., 0., 44., 64., 0.], [64., edge, 0., 64., 44., 0.]] {
            let mut input = markers(HEADER, &anchors);
            input.extend([64., 64., 0.]);
            let [_, _, marker] = layout.run(&input, 3, 0)? else {
                return Err(Buffer);
            };
            assert_eq!(*marker, [2., group, 64., 64., 64., 64.]);
        }
    }
    Ok(())
}
