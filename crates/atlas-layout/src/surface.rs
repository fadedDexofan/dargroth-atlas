//! Depth and colour for the orthographic map. Each terrain has a private
//! WASM instance. JavaScript reads the buffers until the next begin_frame.
//! Projection, interpolation and lighting use f64. Depth is stored as f32,
//! matching the screen and picking buffers used by the browser.
use std::cell::RefCell;

#[derive(Default)]
struct Frame {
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
thread_local! {static FRAME: RefCell<Frame> = RefCell::new(Frame::default());}

#[unsafe(no_mangle)]
pub extern "C" fn begin_frame(
    width: usize,
    height: usize,
    cut: f64,
    scale: f64,
    detail: f64,
    stretch: f64,
    tilt: f64,
    rise: f64,
    cos: f64,
    sin: f64,
    x: f64,
    y: f64,
    ox: f64,
    oy: f64,
) -> *mut u32 {
    FRAME.with_borrow_mut(|f| {
        let len = width.checked_mul(height).unwrap();
        f.width = width;
        f.color.resize(len, 0);
        f.color.fill(0);
        f.depth.resize(len, f32::NEG_INFINITY);
        f.depth.fill(f32::NEG_INFINITY);
        f.cut = cut;
        f.scale = scale;
        f.detail = detail;
        f.preview = scale != detail;
        f.stretch = stretch;
        f.tilt = tilt;
        f.rise = rise;
        f.cos = cos;
        f.sin = sin;
        f.center = [x, y];
        f.origin = [ox, oy];
        f.ramp.resize(4001, 0);
        f.ramp.as_mut_ptr()
    })
}

fn shade(rgb: u32, f: f64) -> u32 {
    let channel = |n: u32| (f64::from((rgb >> n) & 255) * f) as u32;
    0xff000000 | channel(0) | (channel(8) << 8) | (channel(16) << 16)
}
fn ramp_index(height: f64) -> usize {
    (2000. + height * 100. + 0.5).clamp(0., 4000.) as usize
}

impl Frame {
    // Restore world-aligned stone joints only when the camera has settled.
    fn joint(&self, x: usize, y: usize, z: f64, block: f64) -> f64 {
        let u = (x as f64 - self.center[0]) / self.scale;
        let v = ((y as f64 - self.center[1]) / self.scale) * self.tilt + z * self.rise;
        let tx = (self.origin[0] + u * self.cos + v * self.sin) / block;
        let ty = (self.origin[1] - u * self.sin + v * self.cos) / block;
        let edge = (tx - tx.round()).abs().min((ty - ty.round()).abs()) * block * self.detail;
        let noise =
            ((tx.floor() as i32).wrapping_mul(3457) ^ (ty.floor() as i32).wrapping_mul(7717)) & 7;
        if edge < 0.65 {
            0.85
        } else {
            1. - 0.005 * f64::from(noise)
        }
    }
}

// Intersect all three barycentric half-planes before stepping a long span.
// Keep the original vertex order, tolerance and depth tie-breaking so seams
// and coplanar surfaces match the picked floor, even during continuous input.
#[unsafe(no_mangle)]
pub extern "C" fn triangle(
    left: usize,
    right: usize,
    top: usize,
    bottom: usize,
    ax: f64,
    ay: f64,
    ux: f64,
    uy: f64,
    vx: f64,
    vy: f64,
    za: f64,
    zb: f64,
    zc: f64,
    ha: f64,
    hb: f64,
    hc: f64,
    kind: u32,
    solid: u32,
    slant: f64,
) {
    FRAME.with_borrow_mut(|f| {
        let w = f.width;
        assert!(left <= right && right < w && top <= bottom && bottom < f.depth.len() / w);
        let span = right - left;
        let sum = ux + vx;
        let joints = !f.preview && f.detail > 7. && matches!(kind, 0 | 3 | 4);
        let level = ha == hb && ha == hc;
        let solid = if kind == 0 && level {
            f.ramp[ramp_index(ha)]
        } else {
            solid
        };
        for y in top..=bottom {
            let mut u = ux * (left as f64 - ax) + uy * (y as f64 - ay);
            let mut v = vx * (left as f64 - ax) + vy * (y as f64 - ay);
            let mut first = 0.;
            let mut last = span as f64;
            if span > 24 {
                if ux > 0. {
                    first = f64::max(first, (-1e-6 - u) / ux)
                } else if ux < 0. {
                    last = last.min((-1e-6 - u) / ux)
                }
                if vx > 0. {
                    first = f64::max(first, (-1e-6 - v) / vx)
                } else if vx < 0. {
                    last = last.min((-1e-6 - v) / vx)
                }
                if sum > 0. {
                    last = last.min((1.000001 - u - v) / sum)
                } else if sum < 0. {
                    first = first.max((1.000001 - u - v) / sum)
                }
                first = first.floor();
                last = last.ceil();
                if first > last {
                    continue;
                }
                u += ux * first;
                v += vx * first;
            }
            // A level face has one colour and one cutoff decision across its
            // entire span. Keep the exact edge tolerance and depth tie order.
            let start = left + first as usize;
            let end = left + last as usize;
            if level && !joints && slant == 1. {
                if ha > f.cut || start > end {
                    continue;
                }
                let span = y * w + start..=y * w + end;
                for (depth, color) in f.depth[span.clone()].iter_mut().zip(&mut f.color[span]) {
                    if u >= -1e-6 && v >= -1e-6 && u + v <= 1.000001 {
                        let z = za + u * zb + v * zc;
                        if z >= f64::from(*depth) {
                            *depth = z as f32;
                            *color = solid;
                        }
                    }
                    u += ux;
                    v += vx;
                }
                continue;
            }
            for x in start..=end {
                if u >= -1e-6 && v >= -1e-6 && u + v <= 1.000001 {
                    let j = y * w + x;
                    let z = za + u * zb + v * zc;
                    if z >= f64::from(f.depth[j]) {
                        let height = ha + u * (hb - ha) + v * (hc - ha);
                        if height <= f.cut {
                            f.depth[j] = z as f32;
                            let mut rgb = if kind == 0 && !level {
                                f.ramp[ramp_index(height)]
                            } else {
                                solid
                            };
                            if joints {
                                let block = if kind == 3 { 1. } else { 2. };
                                rgb = shade(rgb, slant * f.joint(x, y, z, block));
                            } else if f.preview && slant != 1. {
                                rgb = shade(rgb, slant);
                            }
                            f.color[j] = rgb;
                        }
                    }
                }
                u += ux;
                v += vx;
            }
        }
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn finish_frame() -> *const u32 {
    FRAME.with_borrow_mut(|f| {
        // Compare reconstructed heights, not screen depth. This keeps a flat
        // floor smooth across triangles and adds contact shadows near walls.
        if f.detail > 3. {
            let radius = (f.scale * 0.72).round().clamp(2., 28.) as usize;
            let w = f.width;
            let taps = [1, (radius as f64 * 0.35).ceil() as usize, radius].map(|r| {
                let distance = r as f64 / f.scale;
                (
                    r,
                    r * w,
                    f.stretch * 0.1 + distance * 0.34,
                    distance * f.rise,
                )
            });
            let depth = &f.depth;
            for y in 0..depth.len() / w {
                for x in 0..w {
                    let i = y * w + x;
                    let d = f64::from(depth[i]);
                    if !d.is_finite() {
                        continue;
                    }
                    let mut factor = 1.;
                    for (r, stride, delta, elevation) in taps {
                        if x >= r && (f64::from(depth[i - r]) - d) * f.tilt > delta {
                            factor -= 0.075
                        }
                        if y >= r && (f64::from(depth[i - stride]) - d) * f.tilt + elevation > delta
                        {
                            factor -= 0.09
                        }
                    }
                    if x > 0
                        && y > 0
                        && (depth[i - 1] == f32::NEG_INFINITY || depth[i - w] == f32::NEG_INFINITY)
                    {
                        factor *= 0.8
                    }
                    if factor < 1. {
                        f.color[i] = shade(f.color[i], factor)
                    }
                }
            }
        }
        f.color.as_ptr()
    })
}
#[unsafe(no_mangle)]
pub extern "C" fn depth_buffer() -> *const f32 {
    FRAME.with_borrow(|f| f.depth.as_ptr())
}
