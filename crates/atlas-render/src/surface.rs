//! Depth and colour for the orthographic map. Each terrain has a private
//! WASM instance. JavaScript reads the buffers until the next `begin_frame`.
//! Projection, interpolation and lighting use f64. Depth is stored as f32,
//! matching the screen and picking buffers used by the browser.
use crate::{Buffer, Coordinate, Result, Viewport, resize};
use num_traits::ToPrimitive;

pub struct Camera {
    pub width: usize,
    pub height: usize,
    pub cut: f64,
    pub scale: f64,
    pub detail: f64,
    pub stretch: f64,
    pub tilt: f64,
    pub rise: f64,
    pub cos: f64,
    pub sin: f64,
    pub x: f64,
    pub y: f64,
    pub ox: f64,
    pub oy: f64,
}

pub struct Triangle {
    pub left: usize,
    pub right: usize,
    pub top: usize,
    pub bottom: usize,
    pub ax: f64,
    pub ay: f64,
    pub bx: f64,
    pub by: f64,
    pub cx: f64,
    pub cy: f64,
    pub za: f64,
    pub zb: f64,
    pub zc: f64,
    pub ha: f64,
    pub hb: f64,
    pub hc: f64,
    pub kind: u32,
    pub solid: u32,
}

#[derive(Default)]
pub struct Frame {
    color: Vec<u32>,
    depth: Vec<f32>,
    ramp: Vec<u32>,
    width: usize,
    cut: f64,
    preview: bool,
    scale: f64,
    detail: f64,
    stretch: f64,
    tilt: f64,
    rise: f64,
    center: [f64; 2],
    grid: StoneGrid,
}

#[derive(Default)]
struct StoneGrid {
    cos: f64,
    sin: f64,
    origin: [f64; 2],
}

fn frame_pixels(width: usize, height: usize) -> Result<usize> {
    width
        .checked_mul(height)
        .filter(|&n| n > 0 && n <= i32::MAX as usize / 4)
        .ok_or(Viewport)
}

impl Frame {
    /// # Errors
    /// Rejects invalid dimensions, nonpositive or nonfinite scale and NaN height cuts.
    pub fn begin(&mut self, input: &Camera) -> Result<&mut [u32]> {
        let Camera {
            width,
            height,
            cut,
            scale,
            detail,
            stretch,
            tilt,
            rise,
            cos,
            sin,
            x,
            y,
            ox,
            oy,
        } = *input;
        let len = frame_pixels(width, height)?;
        // Infinite cuts deliberately include or hide every finite elevation.
        if cut.is_nan() || !scale.is_finite() || scale <= 0. {
            return Err(Viewport);
        }
        self.width = 0;
        resize(&mut self.color, len, 0)?;
        resize(&mut self.depth, len, f32::NEG_INFINITY)?;
        self.width = width;

        self.color.fill(0);

        self.depth.fill(f32::NEG_INFINITY);
        self.cut = cut;
        self.scale = scale;
        self.detail = detail;
        self.preview = scale.to_bits() != detail.to_bits();
        self.stretch = stretch;
        self.tilt = tilt;
        self.rise = rise;
        self.center = [x, y];
        self.grid = StoneGrid {
            cos,
            sin,
            origin: [ox, oy],
        };
        self.ramp.resize(4001, 0);
        Ok(&mut self.ramp)
    }
}

const SHORT_SPAN: usize = 24;
const EDGE: f64 = 1e-6;
// Eight stone tones (0.5% apart) and the grout.
const TONES: [f64; 9] = [1., 0.995, 0.99, 0.985, 0.98, 0.975, 0.97, 0.965, 0.85];

fn shade(rgb: u32, factor: f64) -> Result<u32> {
    let channel = |n: u32| {
        (f64::from((rgb >> n) & 255) * factor)
            .to_u32()
            .ok_or(Coordinate)
    };
    Ok(0xff00_0000 | channel(0)? | (channel(8)? << 8) | (channel(16)? << 16))
}

fn stone_palette(solid: u32) -> Result<[u32; TONES.len()]> {
    let mut colors = [0; TONES.len()];
    for (color, tone) in colors.iter_mut().zip(TONES) {
        *color = shade(solid, tone)?;
    }
    Ok(colors)
}

impl Frame {
    fn ramp_color(&self, height: f64) -> Result<u32> {
        let index = (2000. + height * 100. + 0.5)
            .clamp(0., 4000.)
            .to_usize()
            .ok_or(Coordinate)?;
        self.ramp.get(index).copied().ok_or(Buffer)
    }

    // Restore world-aligned stone joints only when the camera has settled.
    fn joint(&self, x: f64, y: f64, depth_value: f64, block: f64) -> Result<f64> {
        let u = (x - self.center[0]) / self.scale;
        let v = ((y - self.center[1]) / self.scale) * self.tilt + depth_value * self.rise;
        let index = self.grid.tone(u, v, block, self.detail)?;
        TONES.get(index).copied().ok_or(Buffer)
    }
}

impl StoneGrid {
    fn tone(&self, u: f64, v: f64, block: f64, detail: f64) -> Result<usize> {
        // Stones span either one or two metres. Their reciprocals are
        // exact in binary, so neither axis needs a division per pixel.
        let tiles_per_metre = if block > 1. { 0.5 } else { 1. };
        let tx = (self.origin[0] + u * self.cos + v * self.sin) * tiles_per_metre;
        let ty = (self.origin[1] - u * self.sin + v * self.cos) * tiles_per_metre;
        // Only distance to the nearest joint matters. At a half block either
        // rounding direction gives the same distance. WASM has a native nearest.
        let joint = |coord: f64| (coord - coord.round_ties_even()).abs() * block * detail < 0.65;
        // Evaluate both axes without branching on the first joint.
        if joint(tx) | joint(ty) {
            return Ok(8);
        }
        let noise = (tx.floor().to_i32().ok_or(Coordinate)?.wrapping_mul(3457)
            ^ ty.floor().to_i32().ok_or(Coordinate)?.wrapping_mul(7717))
            & 7;
        noise.to_usize().ok_or(Coordinate)
    }
}

impl Frame {
    fn solid_face(
        &mut self,
        input: &Triangle,
        gradient: &Gradient,
        left_px: f64,
        solid: u32,
    ) -> Result<()> {
        let Triangle {
            top,
            bottom,
            left,
            right,
            ..
        } = *input;
        let width = self.width;
        for y in top..=bottom {
            let row = y.to_f64().ok_or(Coordinate)?;
            let [mut u, mut v] = gradient.start(left_px - input.ax, row - input.ay);
            let segment = y * width + left..=y * width + right;
            for (depth, color) in self
                .depth
                .get_mut(segment.clone())
                .ok_or(Buffer)?
                .iter_mut()
                .zip(self.color.get_mut(segment).ok_or(Buffer)?)
            {
                if Triangle::inside(u, v) {
                    let depth_value = input.depth_at(u, v);
                    if depth_value >= f64::from(*depth) {
                        *depth = depth_value.to_f32().ok_or(Coordinate)?;
                        *color = solid;
                    }
                }
                u += gradient.ux;
                v += gradient.vx;
            }
        }

        Ok(())
    }
}

#[derive(Clone, Copy)]
struct Scanline {
    start: usize,
    end: usize,
    u: f64,
    v: f64,
}

impl Frame {
    fn solid_line(
        &mut self,
        input: &Triangle,
        gradient: &Gradient,
        y: usize,
        line: Scanline,
        solid: u32,
        palette: Option<&[u32; TONES.len()]>,
    ) -> Result<()> {
        let Scanline {
            start,
            end,
            mut u,
            mut v,
        } = line;
        let width = self.width;
        let row = y.to_f64().ok_or(Coordinate)?;
        let v0 = ((row - self.center[1]) / self.scale) * self.tilt;
        if start > end {
            return Ok(());
        }
        let span = y * width + start..=y * width + end;
        for (x, (depth, color)) in (start..).zip(
            self.depth
                .get_mut(span.clone())
                .ok_or(Buffer)?
                .iter_mut()
                .zip(self.color.get_mut(span).ok_or(Buffer)?),
        ) {
            if Triangle::inside(u, v) {
                let depth_value = input.depth_at(u, v);
                if depth_value >= f64::from(*depth) {
                    *depth = depth_value.to_f32().ok_or(Coordinate)?;
                    *color = if let Some(colors) = palette {
                        let block = if input.kind == 3 { 1. } else { 2. };
                        let coord = (x.to_f64().ok_or(Coordinate)? - self.center[0]) / self.scale;
                        let idx = self.grid.tone(
                            coord,
                            v0 + depth_value * self.rise,
                            block,
                            self.detail,
                        )?;
                        *colors.get(idx).ok_or(Buffer)?
                    } else {
                        solid
                    };
                }
            }
            u += gradient.ux;
            v += gradient.vx;
        }

        Ok(())
    }
}

impl Frame {
    /// Test a container face against the displayed pixel. Each vertex
    /// holds screen x, screen y, world height and projected depth.
    #[must_use]
    pub fn hits(
        &self,
        [x, y]: [usize; 2],
        [[ax, ay, ha, za], [bx, by, hb, zb], [cx, cy, hc, zc]]: [[f64; 4]; 3],
    ) -> bool {
        if x >= self.width
            || y >= self.depth.len() / self.width
            || !ha.is_finite()
            || !hb.is_finite()
            || !hc.is_finite()
            || (ha > self.cut && hb > self.cut && hc > self.cut)
        {
            return false;
        }
        let Some(&depth) = self.depth.get(y * self.width + x) else {
            return false;
        };
        let (Some(px), Some(py)) = (x.to_f64(), y.to_f64()) else {
            return false;
        };
        let vertices = [[ax, ay, ha], [bx, by, hb], [cx, cy, hc]];
        let Some(gradient) = Gradient::from_vertices(&vertices) else {
            return false;
        };
        let [u, v] = gradient.start(px - ax, py - ay);
        let hit_depth = za + u * (zb - za) + v * (zc - za);
        // The frame stores f32 depth. A tap recomputes it in f64.
        Triangle::inside(u, v)
            && (hit_depth - f64::from(depth)).abs() < 0.000_05
            && gradient.pixel_height(&vertices, px, py) <= self.cut
    }

    /// # Errors
    /// Rejects spans outside the frame, nonfinite heights and unrepresentable coordinates.
    pub fn triangle(&mut self, input: &Triangle) -> Result<()> {
        let (left, right) = (input.left, input.right);
        let (top, bottom) = (input.top, input.bottom);
        let width = self.width;
        input.validate(width, self.depth.len())?;
        let vertices = input.vertices();
        let Some(gradient) = Gradient::from_vertices(&vertices) else {
            return Ok(());
        };
        let left_px = left.to_f64().ok_or(Coordinate)?;
        let span = right - left;

        let joints = !self.preview && self.detail > 7. && matches!(input.kind, 0 | 3 | 4);
        let level = input.ha.partial_cmp(&input.hb) == Some(std::cmp::Ordering::Equal)
            && input.ha.partial_cmp(&input.hc) == Some(std::cmp::Ordering::Equal);
        let solid = if input.kind == 0 && level {
            self.ramp_color(input.ha)?
        } else {
            input.solid
        };
        // Match the projected vertex outcodes before interpolating: a face
        // entirely above the cut cannot contribute even a boundary pixel.
        if input.ha > self.cut && input.hb > self.cut && input.hc > self.cut {
            return Ok(());
        }

        let sample_height = !level && (input.kind == 0 || input.near_cut(self.cut));
        if !joints && span <= SHORT_SPAN && !sample_height {
            return self.solid_face(input, &gradient, left_px, solid);
        }
        // Level stone has one base colour. Only build the nine shades
        // for larger triangles, where the table pays for itself.
        let slant = gradient.slant(input, self.scale);
        let palette = if level && joints && span >= 8 && bottom - top >= 3 {
            Some(stone_palette(solid)?)
        } else {
            None
        };
        for y in top..=bottom {
            let row = y.to_f64().ok_or(Coordinate)?;
            let [mut u, mut v] = gradient.start(left_px - input.ax, row - input.ay);
            let (start, end) = if span > SHORT_SPAN {
                let Some((first, last)) = gradient.span(span, u, v) else {
                    continue;
                };
                u += gradient.ux * first;
                v += gradient.vx * first;
                (
                    left + first.to_usize().ok_or(Coordinate)?,
                    left + last.to_usize().ok_or(Coordinate)?,
                )
            } else {
                (left, right)
            };
            if !sample_height && (!joints || palette.is_some()) {
                self.solid_line(
                    input,
                    &gradient,
                    y,
                    Scanline { start, end, u, v },
                    solid,
                    palette.as_ref(),
                )?;
                continue;
            }
            for x in start..=end {
                if Triangle::inside(u, v) {
                    let pixel_index = y * width + x;
                    let depth_value = input.depth_at(u, v);
                    if depth_value >= f64::from(*self.depth.get(pixel_index).ok_or(Buffer)?) {
                        let height = if sample_height {
                            gradient.pixel_height(&vertices, x.to_f64().ok_or(Coordinate)?, row)
                        } else {
                            input.ha
                        };
                        if height <= self.cut {
                            *self.depth.get_mut(pixel_index).ok_or(Buffer)? =
                                depth_value.to_f32().ok_or(Coordinate)?;
                            let mut rgb = if input.kind == 0 && !level {
                                self.ramp_color(height)?
                            } else {
                                solid
                            };
                            if joints {
                                let block = if input.kind == 3 { 1. } else { 2. };
                                rgb = shade(
                                    rgb,
                                    slant
                                        * self.joint(
                                            x.to_f64().ok_or(Coordinate)?,
                                            row,
                                            depth_value,
                                            block,
                                        )?,
                                )?;
                            } else if self.preview && slant.to_bits() != 1_f64.to_bits() {
                                rgb = shade(rgb, slant)?;
                            }
                            *self.color.get_mut(pixel_index).ok_or(Buffer)? = rgb;
                        }
                    }
                }
                u += gradient.ux;
                v += gradient.vx;
            }
        }
        Ok(())
    }

    #[must_use]
    pub fn depth(&self) -> &[f32] {
        &self.depth
    }

    /// # Errors
    /// Requires an initialized frame and a valid shadow radius and colour.
    pub fn finish(&mut self) -> Result<&[u32]> {
        if self.width == 0 {
            return Err(Viewport);
        }
        // Compare reconstructed heights, not screen depth. This keeps a flat
        // floor smooth across triangles and adds contact shadows near walls.
        if self.detail > 3. {
            let radius = (self.scale * 0.72)
                .round()
                .clamp(2., 28.)
                .to_u8()
                .ok_or(Coordinate)?;
            let width = self.width;
            let taps = [
                1,
                (f64::from(radius) * 0.35)
                    .ceil()
                    .to_u8()
                    .ok_or(Coordinate)?,
                radius,
            ]
            .map(|distance_px| {
                let distance = f64::from(distance_px) / self.scale;
                (
                    usize::from(distance_px),
                    usize::from(distance_px).saturating_mul(width),
                    self.stretch * 0.1 + distance * 0.34,
                    distance * self.rise,
                )
            });
            for (y, (line, colors)) in self
                .depth
                .chunks_exact(width)
                .zip(self.color.chunks_exact_mut(width))
                .enumerate()
            {
                let start = y * width;
                let neighbors = taps.map(|(offset, stride, delta, elevation)| {
                    let above = if y >= offset {
                        self.depth.get(start - stride..start - stride + width)
                    } else {
                        None
                    };
                    (offset, above, delta, elevation)
                });
                // In the interior all six samples exist. Handle the clipped
                // border separately so the common path needs no option checks.
                let border = if y >= usize::from(radius) {
                    width.min(usize::from(radius))
                } else {
                    width
                };
                let (clipped, interior) = colors.split_at_mut(border);
                for (x, (&pixel, color)) in line.iter().zip(clipped).enumerate() {
                    if !pixel.is_finite() {
                        continue;
                    }
                    let center = f64::from(pixel);
                    let mut factor = 1.;
                    let mut edge = false;
                    for (offset, above, delta, elevation) in neighbors {
                        if x >= offset {
                            let sample = *line.get(x - offset).ok_or(Buffer)?;
                            if (f64::from(sample) - center) * self.tilt > delta {
                                factor -= 0.075;
                            }
                            edge |= offset == 1 && sample == f32::NEG_INFINITY;
                        }
                        if let Some(previous) = above {
                            let sample = *previous.get(x).ok_or(Buffer)?;
                            if (f64::from(sample) - center) * self.tilt + elevation > delta {
                                factor -= 0.09;
                            }
                            edge |= offset == 1 && sample == f32::NEG_INFINITY;
                        }
                    }
                    if x > 0 && y > 0 && edge {
                        factor *= 0.8;
                    }
                    if factor < 1. {
                        *color = shade(*color, factor)?;
                    }
                }
                shade_interior(line, interior, neighbors, self.tilt)?;
            }
        }
        Ok(&self.color)
    }
}

// Pixel offset, row above if present, height threshold and camera rise.
type ShadowPair<'a> = (usize, Option<&'a [f32]>, f64, f64);

fn shade_interior(
    line: &[f32],
    interior: &mut [u32],
    neighbors: [ShadowPair<'_>; 3],
    tilt: f64,
) -> Result<()> {
    if interior.is_empty() {
        return Ok(());
    }
    let [near, middle, far] = neighbors;
    let near_line = near.1.ok_or(Buffer)?;
    let middle_line = middle.1.ok_or(Buffer)?;
    let far_line = far.1.ok_or(Buffer)?;
    for (i, color) in interior.iter_mut().enumerate() {
        let x = i + far.0;
        let pixel = *line.get(x).ok_or(Buffer)?;
        if !pixel.is_finite() {
            continue;
        }
        let center = f64::from(pixel);
        let mut factor = 1.;
        let mut sample = |left: f32, above: f32, delta: f64, elevation: f64| {
            if (f64::from(left) - center) * tilt > delta {
                factor -= 0.075;
            }
            if (f64::from(above) - center) * tilt + elevation > delta {
                factor -= 0.09;
            }
        };
        let left = *line.get(x - 1).ok_or(Buffer)?;
        let above = *near_line.get(x).ok_or(Buffer)?;
        sample(left, above, near.2, near.3);
        sample(
            *line.get(x - middle.0).ok_or(Buffer)?,
            *middle_line.get(x).ok_or(Buffer)?,
            middle.2,
            middle.3,
        );
        sample(
            *line.get(i).ok_or(Buffer)?,
            *far_line.get(x).ok_or(Buffer)?,
            far.2,
            far.3,
        );
        if left == f32::NEG_INFINITY || above == f32::NEG_INFINITY {
            factor *= 0.8;
        }
        if factor < 1. {
            *color = shade(*color, factor)?;
        }
    }
    Ok(())
}

impl Triangle {
    fn validate(&self, width: usize, pixels: usize) -> Result<()> {
        if self.left > self.right
            || self.right >= width
            || self.top > self.bottom
            || self.bottom >= pixels / width
        {
            return Err(Viewport);
        }
        if !self.ha.is_finite() || !self.hb.is_finite() || !self.hc.is_finite() {
            return Err(Coordinate);
        }
        Ok(())
    }

    fn inside(u: f64, v: f64) -> bool {
        u >= -EDGE && v >= -EDGE && u + v <= 1. + EDGE
    }

    // Coverage can extend a little past a side. Skip solid-face
    // clipping only when the cut clears the top by a full face height.
    fn near_cut(&self, cut: f64) -> bool {
        let hi = self.ha.max(self.hb).max(self.hc);
        let lo = self.ha.min(self.hb).min(self.hc);
        hi + (hi - lo) >= cut
    }

    fn vertices(&self) -> [[f64; 3]; 3] {
        [
            [self.ax, self.ay, self.ha],
            [self.bx, self.by, self.hb],
            [self.cx, self.cy, self.hc],
        ]
    }

    fn depth_at(&self, u: f64, v: f64) -> f64 {
        self.za + u * self.zb + v * self.zc
    }
}

fn edge_height([ax, ay, ha]: [f64; 3], [bx, by, hb]: [f64; 3], x: f64, y: f64) -> f64 {
    let equal = |a: f64, b: f64| a.partial_cmp(&b) == Some(std::cmp::Ordering::Equal);
    let (pos, lo, hi) = if (bx - ax).abs() > (by - ay).abs() {
        (x, ax, bx)
    } else {
        (y, ay, by)
    };
    if equal(ha, hb) || equal(pos, lo) {
        return ha;
    }
    if equal(pos, hi) {
        return hb;
    }
    (ha * (hi - pos) + hb * (pos - lo)) / (hi - lo)
}

struct Gradient {
    ux: f64,
    uy: f64,
    vx: f64,
    vy: f64,
}

impl Gradient {
    fn from_vertices(&[[ax, ay, _], [bx, by, _], [cx, cy, _]]: &[[f64; 3]; 3]) -> Option<Self> {
        let p = (bx - ax) * (cy - ay);
        let q = (by - ay) * (cx - ax);
        let det = p - q;
        // At large projected scales one ulp of a cross product can exceed
        // the absolute threshold. Skip the face if cancellation dominates.
        let uncertainty = 4. * f64::EPSILON * (p.abs() + q.abs());
        (det.abs() >= f64::max(1e-6, uncertainty)).then(|| Self {
            ux: (cy - ay) / det,
            uy: (ax - cx) / det,
            vx: (ay - by) / det,
            vy: (bx - ax) / det,
        })
    }

    // Along an edge, the two adjoining faces must agree even when
    // their third vertices or their winding differ.
    #[inline]
    fn pixel_height(&self, &[first, second, third]: &[[f64; 3]; 3], x: f64, y: f64) -> f64 {
        let [ax, ay, ha] = first;
        let [bx, by, hb] = second;
        let [cx, cy, hc] = third;
        let edge = |ax: f64, ay: f64, bx: f64, by: f64| {
            ((x - ax) * (by - ay)).partial_cmp(&((y - ay) * (bx - ax)))
                == Some(std::cmp::Ordering::Equal)
        };
        if edge(ax, ay, bx, by) {
            return edge_height(first, second, x, y);
        }
        if edge(bx, by, cx, cy) {
            return edge_height(second, third, x, y);
        }
        if edge(cx, cy, ax, ay) {
            return edge_height(third, first, x, y);
        }
        let [u, v] = self.start(x - ax, y - ay);
        ha + u * (hb - ha) + v * (hc - ha)
    }

    fn slant(&self, input: &Triangle, scale: f64) -> f64 {
        if input.kind == 0 {
            let slope = self.ux * (input.hb - input.ha) + self.vx * (input.hc - input.ha);
            (1. - 0.24 * slope.abs() * scale).max(0.72)
        } else {
            1.
        }
    }

    fn start(&self, dx: f64, dy: f64) -> [f64; 2] {
        [self.ux * dx + self.uy * dy, self.vx * dx + self.vy * dy]
    }

    fn span(&self, span: usize, u: f64, v: f64) -> Option<(f64, f64)> {
        let ux = self.ux;
        let vx = self.vx;
        let sum = ux + vx;
        let mut first = 0.;
        let mut last = span.to_f64()?;
        if span > SHORT_SPAN {
            if ux > 0. {
                first = f64::max(first, (-EDGE - u) / ux);
            } else if ux < 0. {
                last = last.min((-EDGE - u) / ux);
            }
            if vx > 0. {
                first = f64::max(first, (-EDGE - v) / vx);
            } else if vx < 0. {
                last = last.min((-EDGE - v) / vx);
            }
            if sum > 0. {
                last = last.min((1. + EDGE - u - v) / sum);
            } else if sum < 0. {
                first = first.max((1. + EDGE - u - v) / sum);
            }
            first = first.floor();
            last = last.ceil();
            if first > last {
                return None;
            }
        }
        Some((first, last))
    }
}

#[cfg(test)]
mod contracts;
