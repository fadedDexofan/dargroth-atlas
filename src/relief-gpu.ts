import { required } from './entry.js';
import type { Surface, View as SurfaceView } from './surface.js';
// Orthographic relief. The camera always looks down, so at a fixed screen
// pixel its closest surface has the greatest world height. Store height
// directly in the depth texture for shadows and picking, including in top view.
import { createCore } from './core.js';
import { materials } from './surface.js';

const vertex = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 edge;
layout(location=2) in float tag;
uniform vec4 camera; // cos, sin, tilt, rise
uniform vec4 view; // origin x,z, scale, stretch
uniform vec2 size;
out vec3 world;
flat out int material;
flat out float slot;
flat out float light;

vec2 project(vec3 p) {
    float across = p.x * camera.x - p.y * camera.y;
    float along = p.x * camera.y + p.y * camera.x;
    return vec2(across, along * camera.z - p.z * view.w * camera.w);
}
void main() {
    world = position;
    material = int(tag) & 255;
    slot = floor(tag / 256.);
    vec2 axis = project(edge);
    light = .68 + .32 * abs(axis.x) / max(length(axis), 1e-8);
    // The software raster samples integer coordinates. GL samples centres.
    vec2 pixel = project(position - vec3(view.xy, 0.)) * view.z + .5;
    gl_Position = vec4(pixel * vec2(2.,-2.) / size, -position.z / 32., 1.);
}`;

const palette = materials
  .map((rgb) => 'vec3(' + (rgb & 255) + '.0,' + ((rgb >> 8) & 255) + '.0,' + ((rgb >> 16) & 255) + '.0)')
  .join(',');

const color = `#version 300 es
precision highp float;
precision highp int;
in vec3 world;
flat in int material;
flat in float slot;
flat in float light;
uniform vec4 settings; // cut, scale, settled detail, preview
out vec4 result;
const vec3 paint[] = vec3[](${palette});

vec3 floorColor(float height) {
    float h = floor(height * 100. + .5) / 100.;
    if (h < -1.6) return vec3(115.,201.,211.) * max(.52, 1. + (h + 1.6) * .042);
    if (h > 1.6) return vec3(249.,172.,83.) * min(1.2, 1. + (h - 1.6) * .027);
    return vec3(232.,216.,179.) * (1. + h * .052);
}
void main() {
    float gradient = abs(dFdx(world.z)) * settings.y;
    if (world.z > settings.x) discard;
    vec3 rgb = material == 0 ? floorColor(world.z) :
        material == 4 ? floorColor(0.) : paint[material];
    if (material == 2 || (material >= 6 && (material & 1) == 0)) rgb *= light;
    rgb = floor(min(rgb,vec3(255.)));
    float slant = material == 0 ? max(.72, 1. - .24 * gradient) : 1.;
    if (settings.w == 1.) rgb *= slant;
    else if (settings.z > 7. && (material == 0 || material == 3 || material == 4)) {
        float block = material == 3 ? 1. : 2.;
        vec2 tile = world.xy / block;
        vec2 gap = abs(tile - round(tile));
        ivec2 cell = ivec2(floor(tile));
        int noise = ((cell.x * 3457) ^ (cell.y * 7717)) & 7;
        float joint = min(gap.x,gap.y) * block * settings.z < .65 ? .85 : 1. - .005 * float(noise);
        rgb *= joint * slant;
    }
    // Offscreen alpha holds the section index. Blending and dithering are off.
    result = vec4(floor(rgb), slot) / 255.;
}`;

const fullscreen = `#version 300 es
void main() {
    vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
    gl_Position = vec4(p, 0., 1.);
}`;

const shadows = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D colors, depths;
uniform vec4 grid; // origin, grid spacing, density
uniform vec3 axes; // cos, sin, tilt
uniform vec3 lens; // scale, detail, stretch
out vec4 result;
void main() {
    ivec2 p = ivec2(gl_FragCoord.xy);
    float z = texelFetch(depths,p,0).r;
    if (z == 1.) {
        result = vec4(0.);
        if (grid.z > 0.) {
            vec2 uv = (gl_FragCoord.xy - .5 * vec2(textureSize(depths,0))) / lens.x;
            uv.y /= -axes.z;
            vec2 tile = (grid.xy + mat2(axes.x,-axes.y,axes.y,axes.x) * uv) / grid.z;
            vec2 normal = vec2(axes.y,axes.x) / axes.z;
            vec2 gap = abs(tile-round(tile)) * grid.z * lens.x /
                sqrt(vec2(axes.x*axes.x,axes.y*axes.y)+normal*normal);
            float alpha = clamp(.5 + .5 * grid.w - min(gap.x,gap.y), 0., 1.) * 22./255.;
            result = vec4(vec3(156.,195.,178.) * alpha/255.,alpha);
        }
        return;
    }
    float f = 1.;
    if (lens.y > 3.) {
        int radius = int(clamp(floor(lens.x * .72 + .5),2.,28.));
        int top = textureSize(depths,0).y - 1;
        bool edge = false;
        for (int i=0; i<3; i++) {
            int r = i == 0 ? 1 : i == 1 ? int(ceil(float(radius)*.35)) : radius;
            float delta = (.1 + float(r) * .34 / (lens.x * lens.z)) / 64.;
            float left = p.x >= r ? texelFetch(depths,p-ivec2(r,0),0).r : 1.;
            float above = p.y + r <= top ? texelFetch(depths,p+ivec2(0,r),0).r : 1.;
            if (z - left > delta) f -= .075;
            if (z - above > delta) f -= .09;
            if (i == 0 && p.x > 0 && p.y < top) edge = left == 1. || above == 1.;
        }
        if (edge) f *= .8;
    }
    result = vec4(texelFetch(colors,p,0).rgb * f, 1.);
}`;

// WebGL 2 doesn't expose depth readback. Encode one tapped texel in RGBA8.
// This pass never runs during camera motion or Live position updates.
const probe = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D colors, depths;
uniform ivec2 at;
out vec4 result;
void main() {
    int z = int(round(texelFetch(depths,at,0).r * 16777215.));
    result = vec4(vec3(z >> 16, (z >> 8) & 255, z & 255)/255., texelFetch(colors,at,0).a);
}`;

type GL = WebGL2RenderingContext;
export type Diagram = Surface & { diagram: Float32Array };
type View = SurfaceView & { grid?: number; density?: number };

function program<Name extends string>(gl: GL, vs: string, fs: string, names: Name[]) {
  const handle = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) throw Error('Relief shader allocation failed');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(handle, shader);
    gl.deleteShader(shader);
  }

  gl.linkProgram(handle);
  if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) {
    const logs = (gl.getAttachedShaders(handle) ?? []).map((s) => gl.getShaderInfoLog(s));
    throw Error('Relief shader failed ' + logs.join(' ') + gl.getProgramInfoLog(handle));
  }

  gl.useProgram(handle);
  if (vs === fullscreen) {
    gl.uniform1i(gl.getUniformLocation(handle, 'colors'), 0);
    gl.uniform1i(gl.getUniformLocation(handle, 'depths'), 1);
  }

  return {
    handle,
    ...(Object.fromEntries(names.map((name) => [name, gl.getUniformLocation(handle, name)])) as Record<
      Name,
      WebGLUniformLocation | null
    >),
  };
}

// Adjacent triangles in the export can belong to different rooms. Merge
// consecutive bounds only while the group stays local in the floor plan.
// Never sort: equal-depth pixels must keep their original picking order.
const batchSpan = 8;
function localBatches(bounds: Float32Array) {
  // Compact in place, retaining a face-word offset for each variable-size batch.
  const ends = new Uint32Array(bounds.length / 6);
  let count = 0;
  for (let i = 0; i < bounds.length;) {
    let x = required(bounds[i]),
      z = required(bounds[i + 1]),
      y = required(bounds[i + 2]);
    let right = required(bounds[i + 3]),
      far = required(bounds[i + 4]),
      high = required(bounds[i + 5]);
    i += 6;
    while (i < bounds.length) {
      const left = Math.min(x, required(bounds[i])),
        nextRight = Math.max(right, required(bounds[i + 3]));
      if (nextRight - left > batchSpan) break;
      const near = Math.min(z, required(bounds[i + 1])),
        nextFar = Math.max(far, required(bounds[i + 4]));
      if (nextFar - near > batchSpan) break;
      x = left;
      z = near;
      right = nextRight;
      far = nextFar;
      y = Math.min(y, required(bounds[i + 2]));
      high = Math.max(high, required(bounds[i + 5]));
      i += 6;
    }
    const k = count * 6;
    bounds[k] = x;
    bounds[k + 1] = z;
    bounds[k + 2] = y;
    bounds[k + 3] = right;
    bounds[k + 4] = far;
    bounds[k + 5] = high;
    ends[count++] = (i / 6) * 4;
  }
  return { boxes: bounds.slice(0, count * 6), ends: ends.slice(0, count) };
}

// Build the GPU stream in a short-lived WASM instance. Do not retain the
// expanded vertices in main memory or interfere with marker/picker buffers.
function upload(gl: GL, model: Diagram) {
  const { diagram, faces, sections } = model;
  if (sections.length > 255 || !diagram.every((v, i) => i % 3 !== 2 || Math.abs(v) < 32))
    throw Error('Diagram exceeds GPU picking range');
  const core = createCore();
  const length = diagram.length + faces.length + sections.length * 2;
  const ptr = core.mesh_input(length);
  if (!ptr) throw RangeError('Relief mesh exceeds available memory');
  const words = new Uint32Array(core.memory.buffer, ptr, length);
  new Float32Array(core.memory.buffer, ptr, diagram.length).set(diagram);
  words.set(faces, diagram.length);
  let start = diagram.length + faces.length;
  for (const [, first, last] of sections) {
    words[start++] = first;
    words[start++] = last;
  }

  const vertices = core.mesh_vertices(diagram.length, faces.length);
  if (!vertices) throw RangeError('Invalid relief mesh');
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array(core.memory.buffer, vertices, (faces.length / 4) * 21),
    gl.STATIC_DRAW,
  );
  if (gl.getError() !== gl.NO_ERROR) throw Error('Relief mesh upload failed');
  // The temporary WASM instance owns the individual triangle bounds.
  const ptrBounds = core.mesh_bounds(1);
  if (!ptrBounds) throw RangeError('Invalid relief batch size');

  return localBatches(new Float32Array(core.memory.buffer, ptrBounds, (faces.length / 4) * 6));
}

type DrawRange = { indexed: boolean; start: number; count: number };
const panMargin = 12;

// Test the projected box against both viewport axes. A two-pixel margin
// covers the half-pixel sampling offset and shader float rounding. Never
// reorder triangles: depth ties also determine which container wins a tap.
function prepareRange(
  gl: GL,
  indices: Uint32Array,
  { boxes: bounds, ends }: ReturnType<typeof localBatches>,
  view: View,
  cut: number,
  first: number,
  last: number,
  margin: number,
): DrawRange | undefined {
  if (first >= last) return;
  const { X, Y, scale, ox, oy, cos, sin, tilt, rise, stretch } = view;
  const w = (X + 2 + margin) / scale,
    h = (Y + 2 + margin) / scale;
  const a = Math.abs(cos),
    b = Math.abs(sin),
    vertical = rise * stretch;
  // Each triangle has four face words and three packed vertices.
  const limit = ((last - first) / 4) * 2;
  let count = 0;
  let startBatch = 0;
  if (first) {
    let stop = ends.length;
    while (startBatch < stop) {
      const mid = (startBatch + stop) >>> 1;
      if (required(ends[mid]) <= first) startBatch = mid + 1;
      else stop = mid;
    }
  }
  let next = first;
  for (let j = startBatch; next < last; j++) {
    const i = next;
    next = required(ends[j]);
    const k = j * 6;
    const low = required(bounds[k + 2]);
    if (low > cut) continue;
    const left = required(bounds[k]),
      near = required(bounds[k + 1]);
    const dx = (required(bounds[k + 3]) - left) * 0.5,
      dz = (required(bounds[k + 4]) - near) * 0.5;
    const x = left + dx - ox,
      z = near + dz - oy;
    if (Math.abs(x * cos - z * sin) > w + dx * a + dz * b) continue;
    const y = (x * sin + z * cos) * tilt,
      extent = (dx * b + dz * a) * tilt;
    if (y - extent - required(bounds[k + 5]) * vertical > h || y + extent - low * vertical < -h) continue;
    // For wide views, keep the original contiguous draw as soon as
    // two thirds of the range would require a fresh index upload.
    if (count >= limit) break;
    const end = Math.min(last, next) * 0.75;
    for (let v = i * 0.75; v < end; v++) indices[count++] = v;
  }

  if (!count) return;
  if (count >= limit) return { indexed: false, start: first * 0.75, count: (last - first) * 0.75 };
  // Accepted vertices remain in ascending order, so a complete span needs no index buffer.
  const firstIndex = required(indices[0]);
  if (required(indices[count - 1]) - firstIndex === count - 1) return { indexed: false, start: firstIndex, count };

  // Each face range owns its part of the GPU index buffer. The floor and
  // decorations must coexist when walls are off, including during a pan.
  const start = first * 0.75 * Uint32Array.BYTES_PER_ELEMENT;
  gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, start, indices, 0, count);
  return { indexed: true, start, count };
}

type Selection = { view: View; cut: number; walls: boolean; decor: boolean; margin: number; ranges: DrawRange[] };

// A translation moves every point by the same screen-space vector. Keep the
// original anchor until the viewport leaves the extra margin on either axis.
function panDistance(old: View, view: View) {
  if (
    old.X !== view.X ||
    old.Y !== view.Y ||
    old.scale !== view.scale ||
    old.cos !== view.cos ||
    old.sin !== view.sin ||
    old.tilt !== view.tilt ||
    old.rise !== view.rise ||
    old.stretch !== view.stretch
  )
    return Infinity;
  const dx = view.ox - old.ox,
    dz = view.oy - old.oy;
  return (
    view.scale * Math.max(Math.abs(dx * view.cos - dz * view.sin), Math.abs(dx * view.sin + dz * view.cos) * view.tilt)
  );
}

export function createReliefGPU(lost: () => void, allowSoftware = false) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const context = canvas.getContext('webgl2', {
    antialias: false,
    depth: false,
    preserveDrawingBuffer: true,
    failIfMajorPerformanceCaveat: !allowSoftware,
  });
  if (!context) return null;
  const gl = context;
  // Software GL is slower than the native WASM rasterizer on CPU-only hosts.
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  if (
    !allowSoftware &&
    debug &&
    /swiftshader|llvmpipe|softpipe|software rasterizer/i.test(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL))
  )
    return null;
  const maxTextureSize: unknown = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  if (typeof maxTextureSize !== 'number' || !Number.isInteger(maxTextureSize) || maxTextureSize <= 0) return null;
  const limit = maxTextureSize;
  canvas.addEventListener('webglcontextlost', lost, { once: true });
  const mesh = program(gl, vertex, color, ['camera', 'view', 'settings', 'size']);
  const light = program(gl, fullscreen, shadows, ['lens', 'grid', 'axes']);
  const sample = program(gl, fullscreen, probe, ['at']);

  gl.disable(gl.DITHER);
  gl.depthFunc(gl.LEQUAL);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  for (let i = 0; i < 3; i++) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, i === 2 ? 1 : 3, gl.FLOAT, false, 28, i * 12);
  }

  gl.bindVertexArray(null);

  const texture = () => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

    return t;
  };

  const pixel = gl.createFramebuffer(),
    tap = texture();
  gl.bindFramebuffer(gl.FRAMEBUFFER, pixel);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1, 1);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tap, 0);

  function checkTarget() {
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE || gl.getError() !== gl.NO_ERROR)
      throw Error('Incomplete relief framebuffer');
  }

  checkTarget();

  const frame = gl.createFramebuffer(),
    colors = texture(),
    depths = texture();

  let geometry: Float32Array | undefined;

  let bounds: ReturnType<typeof localBatches>;

  let indices: Uint32Array;
  let selection: Selection | undefined;

  function resize(w: number, h: number) {
    if (w > limit || h > limit) throw Error('Relief exceeds texture size');
    canvas.width = w;
    canvas.height = h;
    if (gl.drawingBufferWidth !== w || gl.drawingBufferHeight !== h) throw Error('Relief buffer allocation failed');
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, colors);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, colors, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, depths);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, w, h, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depths, 0);
    checkTarget();
  }

  function draw(model: Diagram, view: View, cut: number, walls: boolean, decor: boolean) {
    const { X, Y, ox, oy, cos, sin, tilt, rise, scale, stretch, detailScale = scale } = view;
    const w = 2 * X,
      h = 2 * Y;
    if (gl.isContextLost()) throw Error('Relief context lost');
    if (geometry !== model.diagram) {
      bounds = upload(gl, model);
      indices = new Uint32Array(model.faces.length * 0.75);
      gl.bindVertexArray(vao);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices.byteLength, gl.STREAM_DRAW);
      if (gl.getError() !== gl.NO_ERROR) throw Error('Relief index allocation failed');
      gl.bindVertexArray(null);
      geometry = model.diagram;
      selection = undefined;
    }

    if (w !== canvas.width || h !== canvas.height) resize(w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.viewport(0, 0, w, h);
    gl.enable(gl.DEPTH_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(mesh.handle);
    gl.uniform4f(mesh.camera, cos, sin, tilt, rise);
    gl.uniform4f(mesh.view, ox, oy, scale, stretch);
    gl.uniform2f(mesh.size, w, h);
    gl.uniform4f(mesh.settings, cut, scale, detailScale, scale !== detailScale ? 1 : 0);
    gl.bindVertexArray(vao);
    const pan =
      selection && selection.cut === cut && selection.walls === walls && selection.decor === decor
        ? panDistance(selection.view, view)
        : Infinity;
    if (!selection || pan > selection.margin) {
      const { faces, propStart, wallStart } = model;
      const end = decor ? faces.length : propStart;
      // Avoid extra work during rotation and zoom. Start a guard band only
      // after the camera translates without changing the projection.
      const margin = Number.isFinite(pan) ? panMargin : 0;
      const ranges: DrawRange[] = [];
      const batch = (first: number, last: number) => {
        const range = prepareRange(gl, indices, bounds, view, cut, first, last, margin);
        if (range) ranges.push(range);
      };
      batch(0, walls ? end : wallStart);
      if (!walls && decor) batch(propStart, end);
      selection = { view: { ...view }, cut, walls, decor, margin, ranges };
    }
    for (const range of selection.ranges) {
      if (range.indexed) gl.drawElements(gl.TRIANGLES, range.count, gl.UNSIGNED_INT, range.start);
      else gl.drawArrays(gl.TRIANGLES, range.start, range.count);
    }
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(light.handle);
    gl.uniform3f(light.lens, scale, detailScale, stretch);
    gl.uniform4f(light.grid, ox, oy, view.grid ?? 0, view.density ?? 1);
    gl.uniform3f(light.axes, cos, sin, tilt);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const bytes = new Uint8Array(4);
    let last = -1;

    function read(x: number, y: number) {
      if (x < 0 || x >= w || y < 0 || y >= h || gl.isContextLost()) return null;
      x = Math.floor(x);
      y = Math.floor(y);
      const key = y * w + x;
      if (last !== key) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, pixel);
        gl.viewport(0, 0, 1, 1);
        gl.useProgram(sample.handle);
        gl.uniform2i(sample.at, x, h - 1 - y);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        last = key;
      }

      const z = (required(bytes[0]) << 16) | (required(bytes[1]) << 8) | required(bytes[2]);

      return z === 0xffffff ? null : 32 - (64 * z) / 0xffffff;
    }

    const pick = (x: number, y: number): [number, number, number] | null => {
      const measured = read(x, y);
      if (measured === null) return null;
      // Zero lies between two 24-bit depth values. Avoid negative zero in the readout.
      const height = Math.abs(measured) < 0.000005 ? 0 : measured;
      const u = (Math.floor(x) - X) / scale;
      const t = ((Math.floor(y) - Y) / scale + height * stretch * rise) / tilt;

      return [ox + u * cos + t * sin, oy - u * sin + t * cos, height];
    };

    pick.container = (x: number, y: number) =>
      decor && read(x, y) !== null ? (model.sections[required(bytes[3]) - 1]?.[0] ?? null) : null;

    return pick;
  }

  return {
    canvas,
    draw,
    release() {
      canvas.remove();
      if (!gl.isContextLost()) resize(1, 1);
    },
  };
}
