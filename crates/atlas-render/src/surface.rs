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
    pub ux: f64,
    pub uy: f64,
    pub vx: f64,
    pub vy: f64,
    pub za: f64,
    pub zb: f64,
    pub zc: f64,
    pub ha: f64,
    pub hb: f64,
    pub hc: f64,
    pub kind: u32,
    pub solid: u32,
    pub slant: f64,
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
    cos: f64,
    sin: f64,
    center: [f64; 2],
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
    /// Rejects zero dimensions, nonpositive scale and frames that do not fit in memory.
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
        if !scale.is_finite() || scale <= 0. {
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
        self.cos = cos;
        self.sin = sin;
        self.center = [x, y];
        self.origin = [ox, oy];
        self.ramp.resize(4001, 0);
        Ok(&mut self.ramp)
    }
}

fn shade(rgb: u32, factor: f64) -> Result<u32> {
    let channel = |n: u32| {
        (f64::from((rgb >> n) & 255) * factor)
            .to_u32()
            .ok_or(Coordinate)
    };
    Ok(0xff00_0000 | channel(0)? | (channel(8)? << 8) | (channel(16)? << 16))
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
        let tx = (self.origin[0] + u * self.cos + v * self.sin) / block;
        let ty = (self.origin[1] - u * self.sin + v * self.cos) / block;
        // Only distance to the nearest joint matters. At a half block either
        // rounding direction gives the same distance. WASM has a native nearest.
        let edge = (tx - tx.round_ties_even())
            .abs()
            .min((ty - ty.round_ties_even()).abs())
            * block
            * self.detail;
        if edge < 0.65 {
            return Ok(0.85);
        }
        let noise = (tx.floor().to_i32().ok_or(Coordinate)?.wrapping_mul(3457)
            ^ ty.floor().to_i32().ok_or(Coordinate)?.wrapping_mul(7717))
            & 7;
        Ok(1. - 0.005 * f64::from(noise))
    }
}

impl Frame {
    /// # Errors
    /// Rejects spans outside the active frame and unrepresentable projected coordinates.
    pub fn triangle(&mut self, input: &Triangle) -> Result<()> {
        let Triangle {
            left,
            right,
            top,
            bottom,
            solid,
            ..
        } = *input;
        let width = self.width;
        if left > right || right >= width || top > bottom || bottom >= self.depth.len() / width {
            return Err(Viewport);
        }
        let left_px = left.to_f64().ok_or(Coordinate)?;
        let span = right - left;

        let joints = !self.preview && self.detail > 7. && matches!(input.kind, 0 | 3 | 4);
        let level = input.ha.partial_cmp(&input.hb) == Some(std::cmp::Ordering::Equal)
            && input.ha.partial_cmp(&input.hc) == Some(std::cmp::Ordering::Equal);
        let solid = if input.kind == 0 && level {
            self.ramp_color(input.ha)?
        } else {
            solid
        };
        for y in top..=bottom {
            let row = y.to_f64().ok_or(Coordinate)?;
            let mut u = input.ux * (left_px - input.ax) + input.uy * (row - input.ay);
            let mut v = input.vx * (left_px - input.ax) + input.vy * (row - input.ay);
            let Some((first, last)) = input.span(span, u, v) else {
                continue;
            };
            if span > 24 {
                u += input.ux * first;
                v += input.vx * first;
            }
            // A level face has one colour and one cutoff decision across its
            // entire span. Keep the exact edge tolerance and depth tie order.
            let start = left + first.to_usize().ok_or(Coordinate)?;
            let end = left + last.to_usize().ok_or(Coordinate)?;
            if level && !joints && input.slant.to_bits() == 1_f64.to_bits() {
                if input.ha > self.cut || start > end {
                    continue;
                }
                let span = y * width + start..=y * width + end;
                for (depth, color) in self
                    .depth
                    .get_mut(span.clone())
                    .ok_or(Buffer)?
                    .iter_mut()
                    .zip(self.color.get_mut(span).ok_or(Buffer)?)
                {
                    if u >= -1e-6 && v >= -1e-6 && u + v <= 1.000_001 {
                        let depth_value = input.za + u * input.zb + v * input.zc;
                        if depth_value >= f64::from(*depth) {
                            *depth = depth_value.to_f32().ok_or(Coordinate)?;
                            *color = solid;
                        }
                    }
                    u += input.ux;
                    v += input.vx;
                }
                continue;
            }
            for x in start..=end {
                if u >= -1e-6 && v >= -1e-6 && u + v <= 1.000_001 {
                    let pixel_index = y * width + x;
                    let depth_value = input.za + u * input.zb + v * input.zc;
                    if depth_value >= f64::from(*self.depth.get(pixel_index).ok_or(Buffer)?) {
                        let height =
                            input.ha + u * (input.hb - input.ha) + v * (input.hc - input.ha);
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
                                    input.slant
                                        * self.joint(
                                            x.to_f64().ok_or(Coordinate)?,
                                            row,
                                            depth_value,
                                            block,
                                        )?,
                                )?;
                            } else if self.preview && input.slant.to_bits() != 1_f64.to_bits() {
                                rgb = shade(rgb, input.slant)?;
                            }
                            *self.color.get_mut(pixel_index).ok_or(Buffer)? = rgb;
                        }
                    }
                }
                u += input.ux;
                v += input.vx;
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
    fn span(&self, span: usize, u: f64, v: f64) -> Option<(f64, f64)> {
        let ux = self.ux;
        let vx = self.vx;
        let sum = ux + vx;
        let mut first = 0.;
        let mut last = span.to_f64()?;
        if span > 24 {
            if ux > 0. {
                first = f64::max(first, (-1e-6 - u) / ux);
            } else if ux < 0. {
                last = last.min((-1e-6 - u) / ux);
            }
            if vx > 0. {
                first = f64::max(first, (-1e-6 - v) / vx);
            } else if vx < 0. {
                last = last.min((-1e-6 - v) / vx);
            }
            if sum > 0. {
                last = last.min((1.000_001 - u - v) / sum);
            } else if sum < 0. {
                first = first.max((1.000_001 - u - v) / sum);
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
