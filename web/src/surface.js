import { chamber, floorPositions } from './containers.js';
import { createCore } from './core.js';

/**
 * @typedef {import('./containers.js').Container} Container
 * @typedef {[
 *   kind: string, x: number, z: number, y: number, width: number, depth: number,
 *   height: number, angle: number, id: number
 * ]} Prop
 * @typedef {{
 *   clip: Record<number, number[]>, slopes: Record<number, number[]>,
 *   stairs: number[][], tiles: number[][], deck: number[], walls: number[][], caps: number[]
 * }} Survey
 * @typedef {{
 *   xyz: Float32Array, faces: Uint32Array, floorCount: number, wallStart: number,
 *   propStart: number, propVertex: number, diagram?: Float32Array,
 *   frames: Map<number, NonNullable<ReturnType<typeof chamber>>>,
 *   sections: [id: number, first: number, last: number][]
 * }} Surface
 * @typedef {{
 *   X: number, Y: number, cos: number, sin: number, tilt: number, rise: number, stretch: number,
 *   scale: number, ox: number, oy: number, detailScale?: number
 * }} View
 */
// Orthographic depth buffer. The same depth serves rendering and picking,
// including on WebViews without WebGL. Coordinates in metres: right, down, Y.
/**
 * @returns {Surface}
 * @param {number[][]} data
 * @param {number[]} mask
 * @param {Survey} survey
 * @param {Prop[]} [props]
 * @param {number[]} [backing]
 * @param {Container[]} [containers]
 */
export function terrain(data, mask, survey, props = [], backing = [], containers = []) {
  /** @type {number[]} */
  const xyz = [],
    faces = [];

  /**
   * @param {number} u
   * @param {number} v
   * @param {number} h
   */
  function point(u, v, h) {
    xyz.push(u / 100, v / 100, h / 100);

    return xyz.length / 3 - 1;
  }

  /**
   * @param {number[]} xy
   * @param {number} h
   * @param {number[] | null | undefined} ys
   * @param {number} kind
   */
  function polygon(xy, h, ys, kind) {
    const base = xyz.length / 3;
    for (let j = 0; j < xy.length; j += 2) {
      const i = point(xy[j], xy[j + 1], ys?.[j / 2] ?? h);
      if (i >= base + 2) faces.push(base, i - 1, i, kind);
    }
  }

  for (const i of mask) {
    const clipped = survey.clip[i];
    if (clipped) {
      for (let j = 0; j < clipped.length; j += 9) {
        const start = xyz.length / 3;
        for (let k = j; k < j + 9; k += 3) point(clipped[k], clipped[k + 1], clipped[k + 2]);
        faces.push(start, start + 1, start + 2, 0);
      }

      continue;
    }

    const [avg, , ...xy] = data[i];
    polygon(xy, avg, survey.slopes[i], 0);
  }

  const floorCount = xyz.length;
  for (const [h, ...xy] of survey.stairs) polygon(xy, h, null, 1);
  const deckStart = xyz.length / 3;
  for (const ring of survey.tiles) {
    for (let j = 0; j < ring.length; j += 2) point(ring[j], ring[j + 1], 0);
  }

  for (let i = 0; i < survey.deck.length; i += 3) {
    for (let k = 0; k < 3; k++) faces.push(deckStart + survey.deck[i + k]);
    faces.push(4);
  }

  // Same recessed support as the room renderer. Never extend the navigation
  // range (floorCount) or infer a floor across a shaft from its outline.
  for (let j = 0; j < backing.length; j += 6) {
    const base = xyz.length / 3;
    for (let i = j; i < j + 6; i += 2) point(backing[i], backing[i + 1], -6.5);
    faces.push(base, base + 1, base + 2, 4);
  }

  const wallStart = faces.length,
    start = xyz.length / 3;
  for (const ring of survey.walls) {
    const base = xyz.length / 3;
    for (let i = 0; i < ring.length; i += 2) {
      const a = point(ring[i], ring[i + 1], 110);
      point(ring[i], ring[i + 1], 0);
      const b = i + 2 === ring.length ? base : a + 2;
      faces.push(a, b, b + 1, 2, a, b + 1, a + 1, 2);
    }
  }

  for (let i = 0; i < survey.caps.length; i += 3) {
    for (let k = 0; k < 3; k++) faces.push(start + survey.caps[i + k] * 2);
    faces.push(3);
  }

  const propStart = faces.length,
    propVertex = xyz.length;
  for (const [kind, x, z, y, w, d, h, angle] of props) {
    const a = (angle * Math.PI) / 180,
      cos = Math.cos(a),
      sin = Math.sin(a);

    // Build small, oriented solids from collider centres, extents and rotations.
    /**
     * @param {number} u
     * @param {number} v
     * @param {number} bottom
     * @param {number} width
     * @param {number} depth
     * @param {number} height
     * @param {number} material
     */
    function box(u, v, bottom, width, depth, height, material) {
      const k = xyz.length / 3;
      for (const level of [bottom, bottom + height]) {
        for (const [du, dv] of [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ]) {
          const i = u + (du * width) / 2,
            j = v + (dv * depth) / 2;
          point(x + i * cos - j * sin, z + i * sin + j * cos, y + level);
        }
      }

      for (let i = 0; i < 4; i++) {
        const q = k + i,
          b = k + ((i + 1) % 4);
        faces.push(q, b, b + 4, material + 1, q, b + 4, q + 4, material + 1);
      }

      faces.push(k + 4, k + 5, k + 6, material, k + 4, k + 6, k + 7, material);
    }

    if (kind === 'table' || kind === 'seat') {
      const top = Math.min(h, 12);
      box(0, 0, h - top, w, d, top, 5);
      for (const u of [-0.38, 0.38])
        for (const v of [-0.38, 0.38]) {
          const base = Math.max(-95, Math.min(-y, 0));
          box(w * u, d * v, base, 8, 8, h - top - base, 5);
        }
    } else if (kind === 'bed') {
      box(0, 0, 0, w, d, h, 9);
      box(0, -0.32 * d, h, 0.76 * w, d * 0.24, 6, 11);
    } else if (kind === 'chest' || kind === 'safe' || kind === 'jewel') {
      box(0, 0, 0, w, d, h, 7);
      for (const t of [-0.3, 0.3]) box(0, d * t, h, w + 1, d * 0.085, 3, 13);
    } else {
      box(0, 0, 0, w, d, h, kind === 'statue' ? 15 : 5);
    }
  }

  /** @type {Surface['frames']} */
  const frames = new Map();
  /** @type {Surface['sections']} */
  const sections = [];
  for (const row of containers) {
    const [id, style, m, parts] = row;
    const frame = chamber(row);
    if (!frame) continue;
    frames.set(id, frame);
    const first = faces.length;

    // Use the section transform, including mirrored and tilted objects. An
    // arched lid needs just two bevels. Cabinet fronts keep their own offsets.
    /**
     * @param {number} x
     * @param {number} y
     * @param {number} z
     * @param {number} width
     * @param {number} height
     * @param {number} depth
     * @param {number} material
     */
    function panel(x, y, z, width, height, depth, material, cap = width) {
      const base = xyz.length / 3;
      for (const top of [false, true]) {
        for (const [sx, sz] of [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ]) {
          const u = (x + (sx * (top ? cap : width)) / 2) / 1000,
            v = (y + (top ? height : 0)) / 1000,
            w = (z + (sz * depth) / 2) / 1000;
          /**
           * @param {number} i
           */
          const axis = (i) => (m[i] * u + m[i + 1] * v + m[i + 2] * w + m[i + 3]) / 1000;
          xyz.push(axis(0), axis(8), axis(4));
        }
      }

      for (let i = 0; i < 4; i++) {
        const a = base + i,
          b = base + ((i + 1) % 4);
        faces.push(a, b, b + 4, material + 1, b + 4, a + 4, a, material + 1);
      }

      faces.push(base + 4, base + 5, base + 6, material, base + 4, base + 6, base + 7, material);
    }

    for (const [x, y, z, w, h, d] of parts) {
      const base = y - h / 2;
      if (['cupboard', 'wall', 'shelf', 'safe'].includes(style)) {
        // Draw cupboard sections back to their local frame, so a front
        // collider does not appear as a free-standing sheet in oblique views.
        const front = style === 'cupboard' || style === 'shelf';
        const depth = front ? Math.max(d, z + d / 2) : d;
        panel(x, base, z - (depth - d) / 2, w, h, depth, style === 'safe' || style === 'wall' ? 15 : 5);
        panel(x, y - 24, z + d / 2, Math.min(w * 0.45, 160), 48, 52, 13);
      } else if (style === 'broken') {
        panel(x, base, z, w, h, d, 5);
      } else {
        const lid = h * 0.32;
        panel(x, base, z, w, h - lid, d, 7);
        panel(x, base + h - lid, z, w, lid, d, 7, w * 0.55);
        for (const sign of [-1, 1])
          panel(x, base + h - lid, z + sign * d * 0.29, w + 5, lid + 4, d * 0.08, 13, w * 0.55 + 5);
      }
    }

    sections.push([id, first, faces.length]);
  }

  return {
    xyz: Float32Array.from(xyz),
    faces: Uint32Array.from(faces),
    floorCount,
    wallStart,
    propStart,
    propVertex,
    frames,
    sections,
  };
}

// Preserve the original navigation surface for walking, altitude and route
// queries. Both overview cameras share a separate, level drawing surface.
/**
 * @param {number[][]} data
 * @param {number[]} mask
 * @param {Survey} survey
 * @param {Prop[]} props
 * @param {Container[]} containers
 * @param {number[]} backing
 */
export function schematic(data, mask, survey, props, containers, backing) {
  const furniture = props.filter(
    ([kind]) => !['crate', 'chest', 'box', 'jewel', 'safe'].includes(kind),
  );
  const model = terrain(data, mask, survey, furniture, backing, containers);
  const floor = floorPositions(model, containers);
  const diagram = model.xyz.slice();
  for (let i = 0; i < model.floorCount; i += 3)
    diagram[i + 2] = Math.abs(floor[i + 1]) < 0.01 ? 0 : model.xyz[i + 2];
  model.diagram = diagram;

  return model;
}

// Catalog arrays are immutable. Retain one drawing, including its backing
// identity so a successful retry replaces a floor built while offline.
// Every opening gets a fresh key for the scratch buffers and depth picker.
export function createSchematicCache() {
  /** @type {unknown[]} */
  let previous;
  /** @type {Surface | undefined} */
  let geometry;

  /**
   * @param {number[][]} data
   * @param {number[]} mask
   * @param {Survey} survey
   * @param {Prop[]} props
   * @param {Container[] | null | undefined} containers
   * @param {number[]} backing
   */
  return (data, mask, survey, props, containers, backing) => {
    const sources = [data, mask, survey, props, containers, backing];
    if (!geometry || !previous || sources.some((source, i) => source !== previous[i])) {
      geometry = schematic(data, mask, survey, props, containers ?? [], backing);
      previous = sources;
    }

    return { ...geometry };
  };
}

/**
 * @param {number} r
 * @param {number} g
 * @param {number} b
 */
function tint(r, g, b, f = 1) {
  return (
    (255 << 24) | (Math.min(255, b * f) << 16) | (Math.min(255, g * f) << 8) | Math.min(255, r * f)
  );
}

const ramp = Array.from({ length: 4001 }, (_, i) => {
  const h = (i - 2000) / 100;
  if (h < -1.6) return tint(115, 201, 211, Math.max(0.52, 1 + (h + 1.6) * 0.042));
  if (h > 1.6) return tint(249, 172, 83, Math.min(1.2, 1 + (h - 1.6) * 0.027));

  return tint(232, 216, 179, 1 + h * 0.052);
});

export const materials = [
  0,
  tint(215, 153, 88),
  tint(50, 76, 82),
  tint(129, 159, 158),
  tint(201, 182, 147),
  tint(167, 119, 76),
  tint(100, 66, 44),
  tint(197, 108, 47),
  tint(117, 61, 35),
  tint(99, 143, 139),
  tint(64, 92, 91),
  tint(235, 224, 198),
  tint(181, 164, 139),
  tint(255, 207, 121),
  tint(146, 96, 55),
  tint(144, 151, 144),
  tint(83, 92, 89),
];

/**
 * @param {number} rgb
 * @param {number} f
 */
function shade(rgb, f) {
  return (
    ((rgb & 255) * f) |
    0 |
    ((((rgb >> 8) & 255) * f) << 8) |
    ((((rgb >> 16) & 255) * f) << 16) |
    0xff000000
  );
}

// Scratch space follows the open tier. Closing the view releases its model.
// Each picker is valid until the next draw of this model.
/**
 * @typedef {{
 *   core: ReturnType<typeof createCore>, screen: Float32Array, outside: Uint8Array, rampPtr?: number
 * }} Frame
 * @type {WeakMap<Surface, Frame>}
 */
const buffers = new WeakMap();

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {Surface} model
 * @param {View} view
 * @param {number} cut
 * @param {boolean} walls
 */
export function raster(ctx, model, view, cut, walls, furniture = true) {
  const { faces, wallStart, propStart } = model;
  const xyz = model.diagram ?? model.xyz;
  const { width: w, height: h } = ctx.canvas;
  const { X, Y, cos, sin, tilt, rise, stretch, scale, ox, oy } = view;
  const detailScale = view.detailScale ?? scale;
  let pool = buffers.get(model);
  if (!pool) {
    pool = {
      core: createCore(),
      screen: new Float32Array(xyz.length),
      outside: new Uint8Array(xyz.length / 3),
    };
    buffers.set(model, pool);
  }

  const { core, screen, outside } = pool;
  const rampPtr = core.begin_frame(
    w,
    h,
    cut,
    scale,
    detailScale,
    stretch,
    tilt,
    rise,
    cos,
    sin,
    X,
    Y,
    ox,
    oy,
  );
  if (!rampPtr) throw RangeError('Invalid relief frame');
  if (pool.rampPtr !== rampPtr) {
    new Uint32Array(core.memory.buffer, rampPtr, ramp.length).set(ramp);
    pool.rampPtr = rampPtr;
  }

  const limit = furniture ? xyz.length : (model.propVertex ?? xyz.length);
  for (let i = 0; i < limit; i += 3) {
    const u = xyz[i] - ox,
      v = xyz[i + 1] - oy,
      height = xyz[i + 2] * stretch;
    const t = u * sin + v * cos;
    screen[i] = X + scale * (u * cos - v * sin);
    screen[i + 1] = Y + scale * (t * tilt - height * rise);
    screen[i + 2] = t * rise + height * tilt;
    // Test the rounded screen coordinates used by the rasterizer. A common
    // bit rejects a face only when all vertices lie beyond the same plane.
    outside[i / 3] =
      Number(screen[i] < 0) |
      (Number(screen[i] >= w) << 1) |
      (Number(screen[i + 1] < 0) << 2) |
      (Number(screen[i + 1] >= h) << 3) |
      (Number(xyz[i + 2] > cut) << 4);
  }

  const end = furniture ? faces.length : propStart;
  for (let i = 0; i < end; i += 4) {
    if (!walls && i >= wallStart && i < propStart) {
      i = propStart - 4;
      continue;
    }

    if (outside[faces[i]] & outside[faces[i + 1]] & outside[faces[i + 2]]) continue;
    const a = 3 * faces[i],
      b = 3 * faces[i + 1],
      c = 3 * faces[i + 2],
      kind = faces[i + 3];
    const ha = xyz[a + 2],
      hb = xyz[b + 2],
      hc = xyz[c + 2];
    const ax = screen[a],
      ay = screen[a + 1],
      bx = screen[b],
      by = screen[b + 1],
      cx = screen[c],
      cy = screen[c + 1];
    const left = Math.max(0, Math.ceil(Math.min(ax, bx, cx))),
      right = Math.min(w - 1, Math.floor(Math.max(ax, bx, cx)));
    const top = Math.max(0, Math.ceil(Math.min(ay, by, cy))),
      bottom = Math.min(h - 1, Math.floor(Math.max(ay, by, cy)));
    if (left > right || top > bottom) continue;
    const det = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(det) < 1e-6) continue;
    const ux = (cy - ay) / det,
      uy = (ax - cx) / det,
      vx = (ay - by) / det,
      vy = (bx - ax) / det;
    const za = screen[a + 2],
      zb = screen[b + 2] - za,
      zc = screen[c + 2] - za;
    const side = kind === 2 || (kind >= 6 && kind % 2 === 0);
    // On a diagram wall, both triangles use a horizontal edge for lighting.
    // The diagonal of the second triangle otherwise leaves a dark wedge.
    const diagonal = model.diagram && side && ha !== hb && hb === hc;
    const dx = diagonal ? cx - bx : bx - ax,
      dy = diagonal ? cy - by : by - ay;
    const light = side ? 0.68 + 0.32 * Math.abs(dx / (Math.hypot(dx, dy) || 1)) : 1;
    const solid =
      model.diagram && kind === 4 ? ramp[2000] : side ? shade(materials[kind], light) : materials[kind];
    const slant =
      kind === 0 ? Math.max(0.72, 1 - 0.24 * Math.abs(ux * (hb - ha) + vx * (hc - ha)) * scale) : 1;
    const rendered = core.triangle(
      left,
      right,
      top,
      bottom,
      ax,
      ay,
      ux,
      uy,
      vx,
      vy,
      za,
      zb,
      zc,
      ha,
      hb,
      hc,
      kind,
      solid,
      slant,
    );
    if (rendered === 0) throw RangeError('Invalid relief triangle');
  }

  const colors = core.finish_frame();
  if (!colors) throw RangeError('Invalid relief shading buffer');
  const pixels = new Uint8ClampedArray(core.memory.buffer, colors, w * h * 4);
  const depth = new Float32Array(core.memory.buffer, core.depth_buffer(), w * h);
  // ImageData can directly wrap the WASM colour buffer in a browser.
  if (typeof ImageData !== 'undefined') ctx.putImageData(new ImageData(pixels, w, h), 0, 0);
  else {
    const image = ctx.createImageData(w, h);
    image.data.set(pixels);
    ctx.putImageData(image, 0, 0);
  }

  /**
   * @param {number} x
   * @param {number} y
   */
  const pick = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return null;
    x = Math.floor(x);
    y = Math.floor(y);
    const z = depth[y * w + x];
    if (!Number.isFinite(z)) return null;
    const u = (x - X) / scale,
      v = (y - Y) / scale,
      t = v * tilt + z * rise;

    return [ox + u * cos + t * sin, oy - u * sin + t * cos, (z * tilt - v * rise) / stretch];
  };

  // Re-test only container triangles on a tap. Matching the displayed depth
  // keeps an occluded section from stealing a wall or upper-floor tap.
  /**
   * @param {number} x
   * @param {number} y
   */
  pick.container = (x, y) => {
    if (!furniture || !model.sections || x < 0 || y < 0 || x >= w || y >= h) return null;
    x = Math.floor(x);
    y = Math.floor(y);
    const z = depth[y * w + x];
    if (!Number.isFinite(z)) return null;
    for (const [id, first, last] of model.sections) {
      for (let i = first; i < last; i += 4) {
        const a = faces[i] * 3,
          b = faces[i + 1] * 3,
          c = faces[i + 2] * 3;
        const ax = screen[a],
          ay = screen[a + 1],
          bx = screen[b] - ax,
          by = screen[b + 1] - ay,
          cx = screen[c] - ax,
          cy = screen[c + 1] - ay;
        const det = bx * cy - by * cx;
        if (Math.abs(det) < 1e-6) continue;
        const u = ((x - ax) * cy - (y - ay) * cx) / det,
          v = ((y - ay) * bx - (x - ax) * by) / det;
        if (u < -1e-6 || v < -1e-6 || u + v > 1.000001) continue;
        /**
         * @param {Float32Array} buf
         */
        const at = (buf) => buf[a + 2] * (1 - u - v) + buf[b + 2] * u + buf[c + 2] * v;
        if (at(xyz) <= cut && Math.abs(at(screen) - z) < 0.00005) return id;
      }
    }

    return null;
  };

  return pick;
}
