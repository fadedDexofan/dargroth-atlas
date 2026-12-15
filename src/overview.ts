import type { Batch, createRoomLoader } from './room-worker.js';
import type { RoomMesh, Caster } from './scene-index.js';
import type { Terrain } from './foundations.js';
import { buildIndex, createTracer } from './scene-index.js';
import * as T from './three.js';
import { required } from './entry.js';

// Preserve draw order at coplanar edges. Only reject triangles whose three
// vertices are above the fragment shader cut, with room for float rounding.
export function compactOverview(part: Pick<Batch, 'xyz' | 'indices'>, output: Batch['indices'], height: number) {
  const { xyz, indices } = part;
  const top = height + 0.001;
  let count = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = required(indices[i]),
      b = required(indices[i + 1]),
      c = required(indices[i + 2]);
    if (required(xyz[3 * a + 1]) > top && required(xyz[3 * b + 1]) > top && required(xyz[3 * c + 1]) > top) continue;
    output[count++] = a;
    output[count++] = b;
    output[count++] = c;
  }
  return count;
}

type Part = Omit<Batch, 'spatial'> & Partial<Pick<Batch, 'spatial'>>;

// Only for high Fly while the real overview is unavailable. The survey's
// capped walls are already closed. Do not send them to the room worker:
// its retained mesh ids must stay reserved for the actual distant scene.
export function surveyOverview(
  { xyz, faces, wallStart, propStart }: Terrain,
  signal: AbortSignal,
  invalidate: () => void,
) {
  function layer(start: number, end: number, kind: number): Part {
    const indices = new Uint32Array(((end - start) / 4) * 3);
    let first = Infinity,
      last = -1,
      n = 0;
    for (let i = start; i < end; i += 4) {
      for (let j = 0; j < 3; j++) {
        const id = required(faces[i + j]);
        first = Math.min(first, id);
        last = Math.max(last, id);
        indices[n++] = id;
      }
    }
    // The floor and the walls occupy consecutive ranges in the survey.
    // Keep shared vertices and change only the axis order, XZY to XYZ.
    for (let i = 0; i < n; i++) indices[i] = required(indices[i]) - first;
    const positions = new Float32Array(3 * (last - first + 1));
    let radius2 = 0;
    for (let i = 0; i < positions.length; i += 3) {
      const p = first * 3 + i;
      const x = required(xyz[p]),
        y = required(xyz[p + 2]),
        z = required(xyz[p + 1]);
      positions[i] = x;
      positions[i + 1] = y;
      positions[i + 2] = z;
      radius2 = Math.max(radius2, x * x + y * y + z * z);
    }
    return { xyz: positions, indices, kind, sphere: [0, 0, 0, Math.sqrt(radius2)] };
  }
  const parts = wallStart ? [layer(0, wallStart, 2)] : [];
  if (propStart > wallStart) parts.push(layer(wallStart, propStart, 0));
  return overview(parts, null, signal, invalidate);
}

// These batches use the world coordinates and material families of the room
// tiles. Keep the coarse triangles out of collision, shadow and container queries.
export function overview(
  parts: Part[],
  loader: Pick<ReturnType<typeof createRoomLoader>, 'section'> | null,
  signal: AbortSignal,
  invalidate: () => void,
) {
  const scene = new T.Scene();
  scene.background = new T.Color(0.042, 0.069, 0.078);
  scene.matrixWorldAutoUpdate = false;
  const cut = { value: 0 };
  const shader = new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: { cut },
    vertexShader: `
      attribute float kind;
      varying float surface;
      varying vec3 pos;
      void main() {
        surface = kind;
        pos = position;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying float surface;
      varying vec3 pos;
      uniform float cut;
      float hash(vec2 p) {
        vec3 a = fract(p.xyx * vec3(.1031,.11369,.13787));
        a += dot(a,a.yzx+19.19);
        return fract((a.x+a.y)*a.z);
      }
      void main() {
        vec3 n = normalize(cross(dFdx(pos), dFdy(pos)));
        if (pos.y>cut+.0001) discard;
        float up = max(0.,n.y);
        float side = dot(n, normalize(vec3(-.41,.85,.36)));
        vec3 base = vec3(.485,.468,.415);
        int m = int(surface+.5);
        if (m==1) base=vec3(.36,.405,.39);
        if (m==2) base=vec3(.54,.525,.46);
        if (m==3) base=vec3(.63,.58,.46);
        if (m==4) base=vec3(.449,.321,.227);
        if (m==7) base=vec3(.59,.60,.57);
        if (m==5) base=vec3(.315,.355,.365);
        if (m==11) base=vec3(.84,.61,.22);
        vec2 p = floor(pos.xz*1.15);
        float variation = .91+.13*hash(p)+.06*hash(floor(pos.xz*4.));
        vec3 sky=mix(vec3(.48,.58,.63),vec3(.83,.92,.98),up);
        vec3 sun=vec3(.48,.392,.277)*max(side,0.);
        vec3 col = base*variation*(sky+sun);
        col *= mix(.62,1.,smoothstep(-8.,0.,pos.y));
        gl_FragColor = vec4(col,1.);
      }`,
  });
  function add({ xyz, indices, kind, spatial, sphere }: Part) {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.BufferAttribute(xyz, 3));
    geometry.setAttribute('kind', new T.BufferAttribute(new Uint8Array(xyz.length / 3).fill(kind), 1));
    geometry.setIndex(new T.BufferAttribute(indices, 1));
    if (sphere) geometry.boundingSphere = new T.Sphere(new T.Vector3(sphere[0], sphere[1], sphere[2]), sphere[3]);
    else geometry.computeBoundingSphere();
    const mesh = new T.Mesh(geometry, shader) as RoomMesh;
    if (spatial) mesh.spatial = spatial;
    scene.add(mesh);
    return mesh;
  }
  let meshes = parts.map(add);
  // The worker's spatial tree refers to the original face IDs. Keep its
  // attribute for picking. Only the compact attribute is ever sent to WebGL.
  const ranges = meshes.map((mesh, i) => {
    const { geometry } = mesh;
    const part = required(parts[i]);
    const source = geometry.index;
    const output = part.indices.slice();
    const visible = new T.BufferAttribute(output, 1);
    geometry.setIndex(visible);
    return { mesh, geometry, part, source, visible, output };
  });
  let drawnCut: number | undefined;
  function clip(height: number) {
    if (drawnCut === height) return;
    drawnCut = height;
    for (const { geometry, part, visible, output } of ranges) {
      const count = compactOverview(part, output, height);
      geometry.setDrawRange(0, count);
      visible.clearUpdateRanges();
      if (count) {
        visible.addUpdateRange(0, count);
        visible.needsUpdate = true;
      }
    }
  }
  const trace = createTracer();
  const walls = parts.flatMap(({ kind, xyz, indices }, i) =>
    kind === 0 || kind === 3 || kind === 4 ? [{ id: -1 - i, kind, xyz, faces: indices }] : [],
  );
  // Negative ids occupy a separate namespace from the detailed scene. A lid
  // only belongs to the height that produced it, including after a fast drag.
  let lid: RoomMesh | undefined,
    lastHeight: number | undefined,
    busy = false;
  function removeLid() {
    if (!lid) return;
    scene.remove(lid);
    meshes = meshes.slice(0, -1);
    lid.geometry.dispose();
    lid = undefined;
  }
  function slice(height: number) {
    if (lid) lid.visible = height === lastHeight;
    if (!loader || busy || height === lastHeight || height >= 45) return;
    busy = true;
    loader
      .section(walls, height)
      .then(([cap]) => {
        if (signal.aborted || !cap || cut.value !== height) return;
        removeLid();
        lastHeight = height;
        lid = cap.indices.length ? add(cap) : undefined;
        if (lid) meshes = [...meshes, lid];
      })
      .catch(() => {
        if (signal.aborted || cut.value !== height) return;
        removeLid();
        lastHeight = height;
      })
      .finally(() => {
        busy = false;
        if (!signal.aborted) invalidate();
      });
  }

  return {
    floors: parts.filter((part) => part.kind === 2).map((part) => part.xyz),
    render(renderer: Pick<T.WebGLRenderer, 'render'>, camera: T.PerspectiveCamera, height: number) {
      cut.value = height;
      clip(height);
      slice(height);
      renderer.render(scene, camera);
    },
    pick(ray: Caster) {
      try {
        for (const { mesh, geometry, part, source } of ranges) {
          // Survey picks are rare. Defer their spatial trees until needed.
          mesh.spatial ??= buildIndex(part.xyz, part.indices);
          geometry.setIndex(source);
        }
        return trace(meshes, ray, cut.value);
      } finally {
        for (const { geometry, visible } of ranges) geometry.setIndex(visible);
      }
    },
    dispose() {
      for (const mesh of meshes) mesh.geometry.dispose();
      shader.dispose();
    },
  };
}
