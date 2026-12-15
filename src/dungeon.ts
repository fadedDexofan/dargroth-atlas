import { colliderRoom, inColliderRoom } from './scenery.js';
import { overview, surveyOverview } from './overview.js';
import { entry, required } from './entry.js';
import type { Vec } from './interactions.js';
import type { Pixel } from './comparison.js';
import type { Material } from './rooms.js';
import type { Terrain, Ground } from './foundations.js';
import type { Shader, Texture, UV } from './world.js';
import type { Furniture, Container } from './containers.js';
import type { Batch } from './room-worker.js';
import type { RoomMesh, Caster } from './scene-index.js';
import { readWorld, worldFile, worldMaterials } from './world.js';
import { localModels } from './local-models.js';
import { containerBatches, remainingFurniture, floorPositions } from './containers.js';
import { createRoomLoader } from './room-worker.js';
import { buildIndex, createScene, createTracer } from './scene-index.js';
import { foundations, nestSurface, terrainBatches, campRecesses } from './foundations.js';
import { sectionCaps } from './sections.js';
import { reliefTile, beyondRooms } from './walk.js';
import { fov, furnitureBatches } from './spectator.js';
import * as T from './three.js';

const vertexShader = `
varying vec3 pos;
attribute float kind;
#ifdef LOCAL_MODEL
varying vec2 atlasUV;
#ifdef WORLD
uniform vec4 uvTransform;
#endif
#endif
varying float mat;
void main(){
 pos=position;
 #ifdef LOCAL_MODEL
 #ifdef WORLD
 atlasUV=uv*uvTransform.xy+uvTransform.zw;
 #else
 atlasUV=uv;
 #endif
 #endif
 mat=kind;
 gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
}`;

// Local models keep their original UVs. The reconstructed room uses world-space materials.
const fragmentShader = `
varying vec3 pos;
varying float mat;
uniform float cut, light, reach, clarity;
uniform vec3 lamp;
uniform sampler2D occluders;
#ifdef LOCAL_MODEL
uniform sampler2D surfaceMap;
#ifdef WORLD
uniform float alphaCut;
#endif
#ifdef SURFACE_DETAIL
uniform sampler2D detailMap;
#endif
varying vec2 atlasUV;
#endif
uniform mat4 lightVP;
float shadow(vec3 p,vec3 n){
 vec4 s=lightVP*vec4(p+n*.025,1.);
 if(s.w<=0.)return 1.;
 vec3 v=s.xyz/s.w*.5+.5;
 float edge=max(abs(v.x-.5),abs(v.y-.5));
 if(v.z>=1.||edge>=.49)return 1.;
 float lit=0.;
 for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
  float depth=texture2D(occluders,v.xy+vec2(float(i),float(j))/768.).r;
  lit+=step(v.z-.00032,depth);
 }
 // The shadow map follows the camera. Fade the outer texels so
 // rotating past its border cannot switch a shadow off in one frame.
 return mix(.22+lit*.0866667,1.,smoothstep(.45,.49,edge));
}
float hash(vec2 p){
 vec3 q=fract(vec3(p.xyx)*vec3(.1031,.11369,.13787));
 q+=dot(q,q.yzx+19.19);return fract((q.x+q.y)*q.z);
}
float noise(vec2 p){
 vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1)),f.x),f.y);
}
void main(){
 #ifndef BELOW_CUT
 if(pos.y>cut+.0001)discard;
 #endif
 vec3 n=normalize(cross(dFdx(pos),dFdy(pos)));
 vec3 an=abs(n);
 bool flatFace=an.y>max(an.z,an.x);
 vec2 uv=flatFace?pos.xz:(an.x>an.z?pos.zy:pos.xy);
 vec3 normal=n;
 float footprint=length(fwidth(uv));
 vec3 base=vec3(.49,.47,.435);
 // Fade unresolved pores to their mean rather than sparkling during a pan.
 float grain=mix(noise(uv*71.),.5,smoothstep(.006,.025,footprint));
 float rough=noise(uv*5.)*.25+noise(uv*24.)*.14+grain*.12;
 float tone=.73+rough;
 vec2 block=vec2(1.12,.49);
 int m=int(mat+.5);
 if(m==1){base=vec3(.36,.395,.405);tone*=.74+.32*noise(uv*1.4);}
 if(m==2){base=vec3(.435,.43,.39); block=vec2(.88,.74);}
 if(m==3){base=vec3(.59,.56,.485);block=vec2(1.8,.66);}
 if(m==4){base=vec3(.43,.285,.17);block=vec2(2.4,.24);tone*=.79+.34*noise(uv*vec2(2.,72.));}
 if(m==8){
   vec2 q=(pos.xz+pos.y*vec2(.36,.5))*3.7;
   vec2 flow=q+.75*noise(q*.9)+.29*noise(q*3.3);
   float thread=min(abs(sin(11.*flow.x+4.*flow.y)),abs(sin(5.*flow.y-7.*flow.x)));
   float silk=(1.-smoothstep(.0,.2,thread))*.38;
   base=vec3(.31,.34,.37)+silk;
   tone*=.66+.5*noise(q)+.21*noise(q*5.);
 }
 if(m==9){
   base=vec3(.51,.245,.095);
   tone*=.72+.42*noise(uv*vec2(3.,74.))+.23*noise(uv*vec2(1.,25.));
 }
 if(m==10) base=vec3(.18,.22,.24);
 if(m==11) base=vec3(.91,.57,.17);
 // Aged bronze trim from custom tile shaders with no exported base map.
 if(m==13){
   float patina=smoothstep(.56,.83,.56*noise(uv*3.)+.44*noise(uv*19.));
   base=mix(vec3(.37,.215,.104),vec3(.115,.175,.15),patina);
   tone*=.64+.42*grain;
 }
 if(m==12) base=vec3(.055,.039,.027);
 if(m==5){base=vec3(.30,.32,.305);}
 if(m==6){base=vec3(.575,.49,.36);}
 if(m==7){base=vec3(.72,.65,.51);block=vec2(.86,.7);tone=.9+rough*.52;}
 if(m==0||m==2||m==3||m==4||m==7){
  vec2 tile=(uv+.023*noise(uv*9.))/block;
  tile.x+=.5*mod(floor(tile.y),2.);
  vec2 local=fract(tile)-.5;
  vec2 edge=(.5-abs(local))*block;
  float d=min(edge.x,edge.y),w=clamp(footprint*.38,.003,.08);
  float mortar=smoothstep(.009-w,.009+w,d);
  float stone=hash(floor(tile));
  tone*=.83+.3*stone;
  tone*=mix(.44,1.,mortar);
  // The bevel faces the nearest joint. Keep the geometric normal for shadow bias.
  vec2 side=edge.x<edge.y?vec2(sign(local.x),0.):vec2(0.,sign(local.y));
  vec3 tangent=flatFace?vec3(side.x,0.,side.y):(an.x>an.z?vec3(0.,side.y,side.x):vec3(side,0.));
  float bevel=mortar*(1.-smoothstep(.012,.046,d))*(1.-smoothstep(.026,.09,footprint));
  normal=normalize(n+.64*bevel*(tangent-n*dot(tangent,n)));
  if(m!=4)base*=mix(vec3(.92,.98,1.06),vec3(1.08,1.02,.93),stone);
 }
 #ifdef SURFACE_DETAIL
 // Derive a cotangent frame from the same UVs as the albedo, including mirrored islands.
 vec3 detail=texture2D(detailMap,atlasUV).rgb;
 vec3 px=dFdx(pos),py=dFdy(pos);
 vec2 du=dFdx(atlasUV),dv=dFdy(atlasUV);
 vec3 a=cross(py,n),b=cross(n,px);
 vec3 t=a*du.x+b*dv.x,bt=a*du.y+b*dv.y;
 float strength=.68*inversesqrt(max(1.e-14,max(dot(t,t),dot(bt,bt))));
 vec2 slope=detail.xy*2.-1.;
 normal=normalize(n*sqrt(max(.08,1.-dot(slope,slope)))+strength*(t*slope.x+bt*slope.y));
 #endif
 vec3 toEye=cameraPosition-pos;
 float dist=length(toEye);
 vec3 L=lamp-pos;
 float r=length(L);
 vec3 eye=normalize(toEye);
 vec3 incident=L/max(r,.0001);
 float lambert=max(0.,dot(normal,incident));
 float sky=clamp(normal.y*.46+.54,.13,1.);
 float bounce=.5+.5*sin(pos.x*.59+pos.z*.31+sin(pos.z*.67));
 vec3 cold=mix(vec3(.085,.145,.18),vec3(.32,.54,.63),sky)*(.38+.86*bounce);
 // Skylight for distant plans. Keep the warm lamp and the original albedo.
 cold=mix(cold,vec3(.19,.215,.24)+sky*vec3(.45,.47,.48),clarity*.8);
 float warmth=light*(.095+1.18*lambert)/(1.+.235*r*r);
 if(light>0.&&r<15.)warmth*=mix(shadow(pos,n),1.,smoothstep(13.,15.,r));
 float vein=noise(uv*1.6)+noise(uv*3.7)*.38;
 tone*=.69+.43*vein;
 if(m<9&&m!=4&&m!=5){
  float moss=smoothstep(.68,1.12,vein)*(.5+.5*sin(pos.y*1.4));
  base=mix(base,base*vec3(.53,.71,.54),moss);
 }
 vec3 fire=vec3(1.,.47,.155)*warmth;
 #ifdef LOCAL_MODEL
 vec4 albedo=texture2D(surfaceMap,atlasUV);
 #ifdef ALPHA_CUT
 if(albedo.a<alphaCut)discard;
 #endif
 base=albedo.rgb;
 tone=1.;
 #endif
 vec3 col=(cold+fire)*base*tone;
 #ifdef SURFACE_DETAIL
 float spec=pow(max(0.,dot(normal,normalize(incident+eye))),mix(14.,76.,detail.b));
 col+=vec3(1.,.81,.61)*spec*min(warmth,2.)*(.04+.84*detail.b);
 #endif
 if(m==7)col=(vec3(.67,.69,.71)+fire*.25)*base*tone;
 // Reflected lamp light follows the same visibility and falloff as diffuse light.
 if(m==5||m==10||m==11||m==13){
  vec3 tint=m==5?vec3(.69,.53,.35):base;
  float shine=max(0.,dot(normalize(eye+incident),normal));
  float specular=pow(shine,m==11?32.:18.)*(.55+grain*.65);
  col+=tint*(.12+.16*sky+vec3(1.,.78,.53)*min(warmth,2.)*specular);
 }
 col+=vec3(.065,.1,.115)*pow(1.-abs(dot(n,eye)),3.);
 col=pow(1.-exp(-col*1.43),vec3(.83));
 float haze=pow(smoothstep(.6,reach,dist),.64);
 // Blend into the same background before the existing streaming boundary.
 haze=mix(haze,smoothstep(.82*reach,reach,dist),clarity);
 gl_FragColor=vec4(mix(col,vec3(.063,.11,.136),haze),1.);
}`;

// Depth discontinuities give contact shadows without a light per room.
const postShader = `
varying vec2 v;
uniform sampler2D image,depth,distantImage,distantDepth;
uniform float blend;
uniform vec2 pixel;
float z(vec2 p){
 if(blend>=.5) return .25/(1.-texture2D(distantDepth,p).r*(1.-.25/1600.));
 return .045/(1.-texture2D(depth,p).r*(1.-.045/120.));
}
void main(){
 float a=z(v),shade=0.;
 // Compare against the local depth slope so flat floors do not shade themselves.
 vec2 slope=vec2(dFdx(a),dFdy(a));
 float radius=clamp(90./a,3.,32.);
 for(int i=0;i<12;i++){
  float j=float(i);
  vec2 s=vec2(cos(j*2.4),sin(j*2.4))*pixel*(.18+j*.075)*radius;
  float d=a-z(v+s);
  d+=clamp(dot(slope,s/pixel),-.16,0.);
  shade+=smoothstep(.02,.135,d)*(1.-smoothstep(.2,1.7,d));
 }
 vec2 p=v-.5;
 vec3 base;
 if(blend<=0.)base=texture2D(image,v).rgb;
 else if(blend>=1.)base=texture2D(distantImage,v).rgb;
 else base=mix(texture2D(image,v).rgb,texture2D(distantImage,v).rgb,blend);
 vec3 color=base*(1.-shade*.062)*(1.-mix(.99,.5,blend)*dot(p,p));
 gl_FragColor=vec4(color,1.);
}`;

type RoomScene = Omit<T.Scene, 'children' | 'background'> & {
  children: RoomMesh[];
  background: T.Color;
};
type RoomCaster = T.Raycaster &
  Caster & {
    setFromCamera(coords: Pick<T.Vector2, 'x' | 'y'>, camera: T.PerspectiveCamera): void;
  };
type Surface = Shader & T.ShaderMaterial;
type Skin = Texture & T.Texture;
type LoadedModels = NonNullable<Awaited<ReturnType<typeof localModels>>>;
type Models = LoadedModels & Partial<Pick<Extract<LoadedModels, { textures: unknown }>, 'textures'>>;
type World = NonNullable<Awaited<ReturnType<typeof readWorld>>>;
type Tile = {
  name: string;
  x: number;
  z: number;
  size: number;
  margin: number;
  loading: AbortController | null;
  staged?: boolean;
  error?: boolean;
  meshes?: RoomMesh[];
  dist?: number;
};
type Upload = { tile: Tile; batches: Batch[]; index: number };
type Point = { x: number; y: number; z: number };
type Cap = { xyz: Batch['xyz']; indices: Batch['indices']; spatial?: Batch['spatial'] };
type FileEntry = [string, number, number, number, number?, number?];

const asset = (name: string) => new URL('../data/v0.4/' + name, import.meta.url);

export function dungeon(
  canvas: HTMLCanvasElement,
  tier: number,
  terrain: Terrain,
  invalidate: () => void,
  status: (phase: 'missing' | 'loading' | 'ready') => void,
  ground: Ground,
  containers: Container[],
  modelIds: ReadonlySet<number> | null,
) {
  const context = canvas.getContext('webgl2', { alpha: false, antialias: false });
  if (!context || !window.DecompressionStream) throw Error('WebGL 2');
  const renderer = new T.WebGLRenderer({ canvas, context, alpha: false, antialias: false });
  // Only add() populates this scene. It assigns an index and computes bounds for every mesh.
  const scene = new T.Scene() as RoomScene,
    camera = new T.PerspectiveCamera(fov, 1, 0.045, 120);
  // All room and container vertices are baked in world space. The meshes
  // stay at identity, including during shadow passes and section changes.
  scene.matrixWorldAutoUpdate = false;
  scene.background = new T.Color(0.063, 0.11, 0.136);
  const spatialScene = createScene();
  const trace = createTracer(spatialScene);
  const viewProjection = new T.Matrix4();
  const lamp = new T.Vector3(),
    // All objects passed to trace() are indexed triangle meshes with face indices.
    ray = new T.Raycaster() as RoomCaster;
  const u = {
    lamp: { value: lamp },
    light: { value: 4 },
    cut: { value: 80 },
    reach: { value: 31 },
    clarity: { value: 0 },
  } as {
    lamp: { value: T.Vector3 };
    light: { value: number };
    cut: { value: number };
    reach: { value: number };
    clarity: { value: number };
    occluders: { value: T.DepthTexture | null };
    lightVP: { value: T.Matrix4 };
  };
  const shadowMap = new T.WebGLRenderTarget(768, 768, {
    depthTexture: new T.DepthTexture(768, 768),
  });
  const lightCamera = new T.PerspectiveCamera(113, 1, 0.09, 15);
  u.occluders = { value: shadowMap.depthTexture };
  u.lightVP = { value: new T.Matrix4() };
  const shadowMaterial = new T.ShaderMaterial({
    colorWrite: false,
    side: T.DoubleSide,
    uniforms: { cut: u.cut },
    vertexShader,
    fragmentShader: 'varying vec3 pos; uniform float cut; void main(){if(pos.y>cut)discard;gl_FragColor=vec4(1.);}',
  });
  const material = new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: u,
    vertexShader,
    fragmentShader,
  });
  // The discard in the section shader disables early depth rejection on
  // some GPUs. Use the same shading without that branch below the cut.
  const unclipped = new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: u,
    vertexShader,
    defines: { BELOW_CUT: 1 },
    fragmentShader,
  });
  const frame = new T.WebGLRenderTarget(1, 1, { depthTexture: new T.DepthTexture(1, 1) });
  const farFrame = new T.WebGLRenderTarget(1, 1, {
    samples: Math.min(4, renderer.capabilities.maxSamples),
    depthTexture: new T.DepthTexture(1, 1),
  });
  const blend = { value: 0 };
  const post = new T.Scene(),
    flat = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1),
    pixel = new T.Vector2();
  const quad = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      uniforms: {
        image: { value: frame.texture },
        depth: { value: frame.depthTexture },
        pixel: { value: pixel },
        distantImage: { value: farFrame.texture },
        distantDepth: { value: farFrame.depthTexture },
        blend,
      },
      vertexShader: 'varying vec2 v; void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: postShader,
    }),
  );
  post.add(quad);

  function add(
    xyz: Batch['xyz'],
    index: Batch['indices'],
    kind: number,
    owner?: RoomMesh[] | null,
    spatial: Batch['spatial'] | null = buildIndex(xyz, index),
    sphere?: Batch['sphere'],
  ) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(xyz, 3));
    g.setAttribute('kind', new T.BufferAttribute(new Uint8Array(xyz.length / 3).fill(kind), 1));
    g.setIndex(new T.BufferAttribute(index, 1));
    if (sphere) g.boundingSphere = new T.Sphere(new T.Vector3(sphere[0], sphere[1], sphere[2]), sphere[3]);
    else g.computeBoundingSphere();
    const mesh = new T.Mesh(g, material) as RoomMesh;
    mesh.spatial = spatial;
    scene.add(mesh);
    spatialScene.invalidate();
    owner?.push(mesh);

    return mesh;
  }

  let precise = false,
    sourceOnly = false;

  const solids: [T.BufferGeometry['attributes'][string], number[]][] = [];

  function buildFoundations(backing: number[]) {
    const floor = floorPositions(terrain, containers),
      indices = [];
    for (let i = 0; i < terrain.faces.length; i += 4) {
      const a = required(terrain.faces[i]);
      if (a * 3 >= floor.length) break;
      const b = required(terrain.faces[i + 1]),
        c = required(terrain.faces[i + 2]);
      const center = (offset: number) =>
        (entry(floor, 3 * a + offset) + entry(floor, 3 * b + offset) + entry(floor, 3 * c + offset)) / 3;
      if (tier !== 1 || !nestSurface(tier, center(0), center(1), center(2))) indices.push(a, b, c);
    }

    // Tier-wide floor and seam buffers otherwise survive both frustum tests,
    // even when the torch only reaches a small portion of the floor.
    function addFloor(xyz: ArrayLike<number>, faces: ArrayLike<number>, infill: boolean) {
      const cells: Map<number, number[]> = new Map();
      for (let i = 0; i < faces.length; i += 3) {
        const a = 3 * required(faces[i]),
          b = 3 * required(faces[i + 1]),
          c = 3 * required(faces[i + 2]);
        const ax = required(xyz[a]),
          bx = required(xyz[b]),
          cx = required(xyz[c]);
        const az = required(xyz[a + 2]),
          bz = required(xyz[b + 2]),
          cz = required(xyz[c + 2]);
        const x = Math.floor((ax + bx + cx) / 72);
        const z = Math.floor((az + bz + cz) / 72);
        const key = x * 4096 + z;
        let cell = cells.get(key);
        if (!cell) {
          cell = [];
          cells.set(key, cell);
        }
        cell.push(ax, required(xyz[a + 1]), az, bx, required(xyz[b + 1]), bz, cx, required(xyz[c + 1]), cz);
      }

      for (const verts of cells.values()) {
        const positions = new Float32Array(verts),
          indices = new Uint32Array(positions.length / 3);
        for (let i = 0; i < indices.length; i++) indices[i] = i;
        const m = add(positions, indices, 2);
        m.derived = true;
        m.infill = infill;
      }
    }

    if (backing.length) {
      const slab = new Float32Array(backing.length * 1.5);
      for (let i = 0, j = 0; i < backing.length; i += 2) {
        slab[j++] = entry(backing, i) / 100;
        slab[j++] = -0.065;
        slab[j++] = entry(backing, i + 1) / 100;
      }
      addFloor(
        slab,
        Uint32Array.from({ length: slab.length / 3 }, (_, i) => i),
        true,
      );
    }

    addFloor(floor, indices, false);
    const { stone, mound, core } = foundations(tier, terrain, ground);
    addFloor(
      stone,
      Uint32Array.from({ length: stone.length / 3 }, (_, i) => i),
      true,
    );

    for (const [v, k] of [
      [mound, 8],
      [core, 1],
    ] satisfies [number[], number][]) {
      if (!v.length) continue;
      const mesh = add(
        new Float32Array(v),
        Uint32Array.from({ length: v.length / 3 }, (_, i) => i),
        k,
        null,
        null,
      );
      mesh.derived = mesh.infill = true;
      solids.push([mesh.geometry.getAttribute('position'), v]);
    }
  }

  let lastTop: number | undefined;

  function trimSolids(cut: number) {
    if (!solids.length) return;
    const top = Math.min(5, cut);
    if (lastTop === top) return;
    lastTop = top;
    for (const [pos, src] of solids) {
      for (let i = 1; i < src.length; i += 3) {
        const y = entry(src, i);
        pos.array[i] = top > 0 ? Math.min(top, y) : y;
      }
      pos.needsUpdate = true;
    }
  }

  const stop = new AbortController();
  const loader = createRoomLoader(tier, stop.signal);

  let tiles: Tile[] = [],
    lastKey = '',
    busy = 0,
    wanted: Tile[] = [],
    failed = false;
  let generation = 0;

  let previousX: number | undefined, previousZ: number | undefined;

  const pendingUploads: Upload[] = [];
  // Batch nearby disk/worker completions. Input and Live still draw immediately.
  let refreshTimer: ReturnType<typeof setTimeout> | undefined, lastView: string | undefined;

  // Hero and loot refreshes only move HTML pins and the minimap. Keep the
  // previous WebGL frame until the view, geometry or surface data changes.
  function repaint() {
    lastView = undefined;
    invalidate();
  }

  canvas.addEventListener('webglcontextrestored', repaint, { signal: stop.signal });

  function refreshWorld() {
    if (refreshTimer || stop.signal.aborted) return;
    refreshTimer = setTimeout(
      () => {
        refreshTimer = undefined;
        if (!stop.signal.aborted) repaint();
      },
      busy && generation ? 180 : 48,
    );
  }

  // Spend a limited number of uploads on newly streamed room meshes per
  // animation frame. Off-screen tiles can wait for the next batch.
  function publish(active: boolean) {
    // Avoid redrawing the whole scene for each small group on initial load.
    const limit = active ? 16 : world ? 480 : 128;
    let count = 0;
    while (pendingUploads.length && count < limit) {
      const upload = entry(pendingUploads, 0);
      const { tile, batches } = upload;
      if (!wanted.includes(tile)) {
        tile.staged = false;
        tile.meshes?.forEach(unload);
        delete tile.meshes;
        pendingUploads.shift();
        continue;
      }

      tile.meshes ??= [];
      while (upload.index < batches.length && count < limit) {
        const batch = entry(batches, upload.index++);
        const { xyz, indices, kind, spatial } = batch;
        // A single table may have wooden legs, metal clamps and bronze trim.
        // A finish affects shading only. Keep the source kind for section cuts.
        const finish = batch.surface === undefined ? kind : (world?.fallbacks?.[batch.surface] ?? kind);
        const mesh = add(xyz, indices, batch.st && finish === 11 ? 13 : finish, tile.meshes, spatial, batch.sphere);
        // worldRoom always supplies a complete material together with UVs.
        if (batch.st) {
          mesh.geometry.setAttribute('uv', new T.BufferAttribute(batch.st, 2));
          mesh.geometry.setDrawRange(0, batch.count as number);
          mesh.scenery = batch as Material;
          // Three sorts opaque draws by shader creation time. At equal depth
          // the last draw wins, so use the packed material slot instead.
          // This keeps the wood above the metal pass on tier III chair 433360.
          if (world?.surfaces[mesh.scenery.surface]) mesh.renderOrder = 1 + mesh.scenery.surface;
        }

        mesh.sectionKind = kind;
        count++;
      }

      if (upload.index === batches.length) {
        if (!precise && (beyondRooms(tile.x, tile.z) || beyondRooms(tile.x + 64, tile.z + 64))) fromPlan(tile, true);
        tile.staged = false;
        pendingUploads.shift();
      }
    }

    if (count) generation++;
    if (pendingUploads.length) invalidate();
    pump();
  }

  // A tier-wide mesh shares the room worker, but never replaces its collision
  // tree. A slow or unavailable download must leave the room camera usable.
  let patches: Batch[] = [];
  let distant: ReturnType<typeof overview> | undefined;
  let preview: typeof distant;
  let fetching = false,
    missingOverview = false,
    missingTerrain = false;
  function clearPreview() {
    preview?.dispose();
    preview = undefined;
  }
  async function readTerrain() {
    try {
      const response = await get('terrain-' + tier + '.bin');
      return await loader.scenery(await response.arrayBuffer());
    } catch {
      missingTerrain = true;
      return [];
    }
  }
  async function loadOverview() {
    fetching = true;
    status('loading');
    try {
      const file = await get('overview-' + tier + '.bin');
      const parts = await loader.scenery(await file.arrayBuffer());
      if (!parts.length) throw Error('Empty overview');
      if (!stop.signal.aborted) distant = overview([...parts, ...patches], loader, stop.signal, repaint);
    } catch {
      missingOverview = true;
    } finally {
      fetching = false;
      if (!stop.signal.aborted) {
        pump();
        repaint();
      }
    }
  }

  async function get(name: string, signal = stop.signal) {
    const r = await fetch(asset(name), { signal });
    if (!r.ok) throw Error(name);

    return r;
  }

  const surfaces: Map<number, Surface> = new Map();

  let modelCount: number | null = null;

  let world: World | null | undefined,
    skins: ReturnType<typeof worldMaterials> | undefined,
    worldError = false;

  function texture(bitmap: ImageBitmap) {
    const map = new T.Texture(bitmap) as Skin;
    map.wrapS = map.wrapT = T.RepeatWrapping;
    map.flipY = false;
    map.needsUpdate = true;

    return map;
  }

  function scenery(map: Texture, detail: Texture | null, uv: UV, clip: number) {
    return new T.ShaderMaterial({
      side: T.DoubleSide,
      uniforms: {
        ...u,
        surfaceMap: { value: map },
        uvTransform: { value: uv },
        alphaCut: { value: clip },
        ...(detail ? { detailMap: { value: detail } } : {}),
      },
      vertexShader,
      fragmentShader,
      defines: {
        LOCAL_MODEL: 1,
        WORLD: 1,
        ...(clip ? { ALPHA_CUT: 1 } : {}),
        ...(detail ? { SURFACE_DETAIL: 1 } : {}),
      },
    }) as Surface;
  }

  function loadModels(local: Models) {
    modelCount = local.found.size;
    // localModels supplies streaming textures only when the world loader is active.
    if (local.textures)
      (skins as ReturnType<typeof worldMaterials>).containers(local.textures as [string, (string | null)?][]);
    for (const [id, bitmap] of local.images) {
      if (id < 0) continue;
      const map = texture(bitmap);
      const detail = local.images.get(-id - 1);
      const shader = new T.ShaderMaterial({
        side: T.DoubleSide,
        uniforms: {
          ...u,
          surfaceMap: { value: map },
          ...(detail ? { detailMap: { value: texture(detail) } } : {}),
        },
        vertexShader,
        fragmentShader,
        defines: { LOCAL_MODEL: 1, ...(detail ? { SURFACE_DETAIL: 1 } : {}) },
      }) as Surface;
      surfaces.set(id, shader);
    }

    for (const batch of local.batches) {
      const mesh = add(
        batch.xyz,
        batch.indices,
        batch.kind,
        null,
        'spatial' in batch ? batch.spatial : undefined,
        'sphere' in batch ? batch.sphere : undefined,
      );
      mesh.geometry.setAttribute('uv', new T.BufferAttribute(batch.st, 2));
      if (local.textures && batch.texture >= 0) {
        mesh.scenery = { surface: -batch.texture - 1 };
        // Container slots follow all 16-bit room slots on depth ties.
        mesh.renderOrder = 0x10001 + batch.texture;
      } else {
        const surface = surfaces.get(batch.texture);
        if (surface) mesh.localSurface = surface;
      }
      mesh.containerIds = batch.owners;
    }
  }

  const start = async () => {
    try {
      world = await readWorld(tier, stop.signal);
    } catch {
      worldError = true;
    }

    if (stop.signal.aborted) return;
    if (world) skins = worldMaterials(world.surfaces, stop.signal, refreshWorld, texture, scenery);
    const [files, furniture, backing] = (
      world
        ? [world.tiles, { instances: [] }, []]
        : await Promise.all(
            ['rooms', 'furniture', 'backing'].map(async (name) => (await get(name + '-' + tier + '.json')).json()),
          )
    ) as [FileEntry[], Furniture, number[]];
    if (stop.signal.aborted) return;
    precise = !!world || files[0]?.[4] === 32;
    const terrainReady = world ? readTerrain() : null;
    if (!world) buildFoundations(backing);
    let local;
    try {
      local = await localModels(tier, modelIds, stop.signal, !!world, loader.models);
    } catch {
      modelCount = -1;
    }

    if (terrainReady) {
      const groundPatches = await terrainReady;
      if (!stop.signal.aborted) {
        const reconstructed = colliderRoom(tier, terrain, ground);
        patches = [
          ...terrainBatches(tier, terrain),
          ...campRecesses(tier, terrain),
          ...groundPatches,
          ...reconstructed,
        ];
        for (const patch of patches) {
          // Private packs can include the original altar and masonry. The
          // shared tier overview still needs its own lightweight survey.
          if (world?.colliderRoom && reconstructed.includes(patch) && patch.kind !== 2) continue;
          const surface = add(patch.xyz, patch.indices, patch.kind, null, patch.spatial, patch.sphere);
          surface.infill = surface.derived = true;
          if (patch.kind === 0) surface.sectionKind = 0;
        }
      }
    }
    if (stop.signal.aborted) {
      if (local) for (const bitmap of local.images.values()) bitmap.close();

      return;
    }

    if (local) {
      loadModels(local);
      furniture.instances = furniture.instances.filter(([, ...matrix]) => !local.furniture.has(matrix.join()));
    } else {
      for (const { xyz, indices, material, owners } of containerBatches(containers)) {
        const mesh = add(new Float32Array(xyz), new Uint32Array(indices), material);
        mesh.derived = !world;
        mesh.containerIds = new Uint32Array(owners);
      }
    }

    if (!world)
      for (const { xyz, indices, material } of furnitureBatches(remainingFurniture(furniture, containers)))
        add(new Float32Array(xyz), new Uint32Array(indices), material).derived = true;
    tiles = files.map(([name, x, z, , size = 64, margin = 0]) => ({ size, name, x, z, margin, loading: null }));
    lastKey = '';
    repaint();
  };

  function unload(mesh: RoomMesh) {
    scene.remove(mesh);
    spatialScene.invalidate();
    mesh.geometry.dispose();
  }

  function fromPlan(tile: Tile, edgeOnly = false) {
    if (!edgeOnly) tile.meshes = [];
    for (const [kind, v] of reliefTile(terrain, tile.x, tile.z, edgeOnly)) {
      // Furniture has its own layer even when room geometry is unavailable.
      if (kind === 4 || kind === 5) continue;
      const indices = Uint32Array.from({ length: v.length / 3 }, (_, i) => i);
      const surface = add(new Float32Array(v), indices, kind, tile.meshes);
      if (kind === 0) surface.sectionKind = 0;
    }
  }

  function simplified(x: number, z: number) {
    return (
      (!!world && !world.colliderRoom && inColliderRoom(tier, x, z)) ||
      (!precise && beyondRooms(x, z)) ||
      tiles.some(
        (t) => (t.error || t.name === 'relief') && x >= t.x && x < t.x + t.size && z >= t.z && z < t.z + t.size,
      )
    );
  }

  async function load(tile: Tile) {
    busy++;
    const request = new AbortController();
    tile.loading = request;
    const { signal } = request;
    try {
      const r = world ? await worldFile(tile.name, signal) : await get(tile.name, signal);
      const payload = await r.arrayBuffer();
      if (signal.aborted) return;
      const batches = await loader.decode(payload, world?.contacts?.[tile.name]);
      if (signal.aborted) return;
      tile.staged = true;
      pendingUploads.push({ tile, batches, index: 0 });
    } catch {
      if (!signal.aborted) {
        tile.error = true;
        if (world) tile.meshes = [];
        else fromPlan(tile);
      }
    } finally {
      busy--;
      tile.loading = null;
      if (!stop.signal.aborted) {
        pump();
        if (world) refreshWorld();
        else invalidate();
      }
    }
  }

  function pump() {
    for (const tile of wanted) {
      if (busy >= 3) break;
      if (tile.loading || tile.staged || tile.meshes) continue;
      if (tile.error && precise) tile.meshes = [];
      else if (tile.error || tile.name === 'relief') fromPlan(tile);
      else void load(tile);
    }

    failed = wanted.some((t) => t.error);
    status(
      failed || skins?.missing || missingOverview || missingTerrain
        ? 'missing'
        : fetching || wanted.some((t) => !t.meshes || t.staged)
          ? 'loading'
          : 'ready',
    );
  }

  function stream(x: number, z: number, reach: number) {
    const key = [Math.floor(x / 3), Math.floor(z / 3), reach].join();
    if (key === lastKey || !tiles.length) return;
    lastKey = key;
    const loadRadius = reach + (world ? 4 : 9);
    for (const t of tiles) {
      t.dist = Math.hypot(
        Math.max(0, Math.abs(t.x + t.size / 2 - x) - t.size / 2),
        Math.max(0, Math.abs(t.z + t.size / 2 - z) - t.size / 2),
      );
      t.dist = Math.max(0, t.dist - t.margin);
      // A pending tile outside the new neighbourhood would be discarded on
      // arrival. Release its download slot now, especially after teleporting.
      if (t.loading && t.dist >= loadRadius) t.loading.abort();
      if (!t.staged && t.meshes && t.dist > reach + (precise ? 10 : 27)) {
        t.meshes.forEach(unload);
        delete t.meshes;
      }
    }

    // Prioritize the next rooms along the trajectory, without allowing a
    // teleport or an old speed sample to displace the current room.
    const dx = x - (previousX ?? x),
      dz = z - (previousZ ?? z);
    previousX = x;
    previousZ = z;
    const length = Math.hypot(dx, dz);
    const scale = length > 0 && length < 15 ? 8 / length : 0;

    const priority = (t: Tile & { dist: number }) =>
      t.dist === 0
        ? 0
        : t.dist + Math.hypot(t.x + t.size / 2 - x - dx * scale, t.z + t.size / 2 - z - dz * scale) * 0.35;
    // The pass above sets a distance for every tile before prioritization.
    wanted = (tiles as (Tile & { dist: number })[])
      .filter((t) => t.dist < loadRadius)
      .sort((a, b) => priority(a) - priority(b));
    pump();
  }

  let lid: RoomMesh | null | undefined,
    lastCut: number | undefined,
    sectionKey = '',
    slicing = false,
    requestedSection: { key: string; cut: number } | undefined;

  function replaceLid({ xyz, indices, spatial }: Cap, cut: number, key: string) {
    if (lid) unload(lid);
    lid = indices.length ? add(xyz, indices, 7, null, spatial) : null;
    if (lid) lid.visible = false;
    lastCut = cut;
    sectionKey = key;
  }

  function isSectionLayer(mesh: RoomMesh): mesh is RoomMesh & { sectionKind: 0 | 3 | 4 } {
    const kind = mesh.sectionKind;
    return kind === 0 || kind === 3 || kind === 4;
  }

  function closeWalls(cut: number, eye: Vec) {
    const layers = [];
    // Keep one neighbourhood while panning, rather than rebuilding on every
    // change in distance to a single batch at the edge of the view.
    const cx = Math.round(eye[0] / 12) * 12,
      cz = Math.round(eye[2] / 12) * 12;
    if (cut < 45 && eye[1] > cut) {
      for (const mesh of scene.children) {
        if (!isSectionLayer(mesh)) continue;
        const sphere = mesh.geometry.boundingSphere;
        if (
          Math.abs(sphere.center.y - cut) > sphere.radius ||
          Math.hypot(sphere.center.x - cx, sphere.center.z - cz) > sphere.radius + 48
        )
          continue;
        layers.push(mesh);
      }
    }

    const key = layers.map((m) => m.id).join(',');
    requestedSection = { key, cut };
    if (!layers.length) return false;
    if (lastCut === cut && key === sectionKey) return true;
    if (slicing || wanted.some((t) => t.staged || !t.meshes)) return false;
    // Only wall and door layers with known section kinds passed the filter.
    const parts = layers.map((m) => ({
      id: m.id,
      xyz: m.geometry.getAttribute('position').array,
      faces: m.scenery ? m.geometry.index.array.subarray(0, m.scenery.count) : m.geometry.index.array,
      kind: m.sectionKind,
    }));
    // Always render the requested plane. A cap belongs to one height and
    // neighbourhood only. Coalesce edits while the worker is busy and let
    // the next frame request the newest plane if it changed in flight.
    if (!world && lastCut === undefined) {
      replaceLid(sectionCaps(parts, cut), cut, key);

      return true;
    }

    const current = () => !stop.signal.aborted && requestedSection?.key === key && requestedSection.cut === cut;
    slicing = true;
    loader
      .section(parts, cut)
      .then((sections) => {
        if (current()) replaceLid(entry(sections, 0), cut, key);
      })
      .catch(() => {
        if (current()) replaceLid(sectionCaps(parts, cut), cut, key);
      })
      .finally(() => {
        slicing = false;
        if (!stop.signal.aborted) repaint();
      });

    return false;
  }

  let previousShadow: string | undefined;
  const pose = new T.Matrix4();

  function draw(
    eye: Vec,
    yaw: number,
    pitch: number,
    cut: number,
    torch: boolean,
    orbit: boolean,
    active: boolean,
    aerial = false,
    probe = false,
    orbitDistance = Infinity,
  ) {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    // The contact shadow kernel samples depth in pixels. Resizing on input
    // changes its footprint on the floor and darkens the entire moving view.
    const ratio = Math.min(devicePixelRatio, 1.7, Math.sqrt(1500000 / (w * h)));
    const W = Math.floor(w * ratio),
      H = Math.floor(h * ratio);
    if (canvas.width !== W || canvas.height !== H) {
      renderer.setSize(W, H, false);
      frame.setSize(W, H);
      pixel.set(1 / W, 1 / H);
    }

    // Match Fly at the 1.55 m jewelry-box framing. Compensate for the
    // shader's distance attenuation up to the existing room light limit.
    const falloff = (distance: number) => 1 + 0.235 * distance * distance;
    // Flying a few millimetres across 4 m used to multiply lamp power by
    // 7.5. Ease into the overhead exposure as the camera rises from 4 to 9 m.
    const ascent = aerial ? Math.min(1, Math.max(0, (eye[1] - 4) / 5)) : 0;
    const lift = ascent * ascent * (3 - 2 * ascent);
    const strength = orbit
      ? Math.min(31, (4.1 * falloff(Math.max(1.55, orbitDistance))) / falloff(1.55))
      : 4.1 + (31 - 4.1) * lift;
    const light = torch ? strength : 0;
    // Keep close inspections unchanged. At 30 m the walking fog previously
    // replaced over 90% of the room colour with the background.
    const t = orbit ? Math.min(1, Math.max(0, (orbitDistance - 4) / 11)) : 0;
    const clarity = orbit ? t * t * (3 - 2 * t) : lift * Math.min(1, Math.max(0, (eye[1] - 9) / 7));
    if (world) {
      const view = [...eye, yaw, pitch, cut, light, clarity, orbit, aerial, sourceOnly, w, h, W, H].join();
      if (!probe && view === lastView && !pendingUploads.length) return;
      lastView = view;
      if (skins?.missing) status('missing');
    }

    // A high or disabled section does not bring the main floor closer.
    // Use the lower of the section and the usual room roof for Fly LOD.
    const range = orbit ? orbitDistance : aerial ? eye[1] - Math.min(cut, 2.8) : 0;
    // start() installs terrain before publishing the tile list and requesting a repaint.
    if (tiles.length && Number.isFinite(range) && range >= 13 && !distant && !fetching && !missingOverview)
      void loadOverview();
    // A click after delivery but before this frame still sees the survey.
    if (distant && preview) clearPreview();
    // Keep the requested Fly pose during a delayed or failed download.
    // The temporary survey neither enables Orbit fitting nor changes room collision.
    const fallback = tiles.length && !distant && aerial && !orbit && !sourceOnly && range > 17;
    if (fallback && !preview) preview = surveyOverview(terrain, stop.signal, repaint);
    const far = fallback ? preview : distant;
    const mix = far && Number.isFinite(range) ? Math.min(1, Math.max(0, (range - 17) / 5)) : 0;
    blend.value = mix * mix * (3 - 2 * mix);
    camera.near = 0.045;
    camera.far = 120;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    camera.position.set(...eye);
    camera.rotation.set(pitch, -yaw, 0, 'YXZ');
    // Blend fog in the shader while keeping discrete streaming radii.
    // A continuous stream key would rescan every tile on every vertical move.
    const groundReach = world ? 23 : precise ? 26 : 35;
    const overheadReach = world ? 37 : precise ? 44 : 68;
    const reach = orbit || aerial ? overheadReach : groundReach;
    u.cut.value = cut;
    u.reach.value = orbit ? reach : groundReach + (reach - groundReach) * lift;
    u.clarity.value = clarity;
    requestedSection = undefined;
    scene.background.setRGB(0.063, 0.11, 0.136);
    lamp.set(-0.36, 0.29, -0.28).applyQuaternion(camera.quaternion).add(camera.position);
    u.light.value = light;
    if (blend.value < 1) stream(eye[0], eye[2], reach);
    if (pendingUploads.length) publish(active);
    if (far && blend.value > 0) {
      // The wider depth interval is isolated from room-scale shadows.
      farFrame.setSize(W, H);
      camera.near = 0.25;
      camera.far = 1600;
      camera.updateProjectionMatrix();
      renderer.setRenderTarget(farFrame);
      far.render(renderer, camera, cut);
      if (blend.value === 1) {
        renderer.setRenderTarget(null);
        renderer.render(post, flat);
        return true;
      }
      camera.near = 0.045;
      camera.far = 120;
      camera.updateProjectionMatrix();
    }
    const slicingVisible = !sourceOnly && cut < 45 && eye[1] > cut;
    const showLid = slicingVisible && closeWalls(cut, eye);
    trimSolids(cut);
    const nearMeshes = spatialScene.select(scene.children, eye, cut, reach, aerial, sourceOnly, lid);
    for (const m of nearMeshes) {
      m.material = m.localSurface ?? (m.spatial && required(m.spatial.bounds[4]) <= cut ? unclipped : material);
    }

    // The shader never samples shadows beyond 15 m. Include the cut tolerance.
    if (torch && lamp.y - cut < 15.001) {
      lightCamera.position.copy(lamp);
      lightCamera.quaternion.copy(camera.quaternion);
      lightCamera.updateMatrixWorld();
      u.lightVP.value.multiplyMatrices(lightCamera.projectionMatrix, lightCamera.matrixWorldInverse);
      // A changed view never samples the previous lamp's depth map.
      // Identical poses (e.g. refreshed markers) can reuse it.
      const shadowKey = [generation, cut, reach, sourceOnly, nearMeshes.length].join();
      if (previousShadow !== shadowKey || !pose.equals(u.lightVP.value)) {
        pose.copy(u.lightVP.value);
        previousShadow = shadowKey;
        spatialScene.clip(u.lightVP.value, cut);
        scene.overrideMaterial = shadowMaterial;
        renderer.setRenderTarget(shadowMap);
        renderer.render(scene, lightCamera);
        scene.overrideMaterial = null;
      }
    }

    camera.updateMatrixWorld();
    viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    spatialScene.clip(viewProjection, cut + 0.0001);
    if (skins) {
      skins.begin();
      for (const m of nearMeshes) {
        if (m.visible && m.scenery) {
          // Scene selection assigned the distance for each visible surface.
          m.material = (skins.material(m.scenery.surface, m.range as number) as Surface | null) ?? m.material;
        }
      }

      skins.end();
    }

    if (lid) lid.visible = showLid;
    renderer.setRenderTarget(frame);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(post, flat);
    // Picking and movement must also see objects outside the current frustum.
    for (const mesh of nearMeshes) mesh.visible = true;

    return true;
  }

  function hitAt(x: number, y: number) {
    ray.setFromCamera({ x, y }, camera);
    if (blend.value >= 0.5) return (preview ?? distant)?.pick(ray);
    const hit = trace(scene.children, ray, u.cut.value + 0.0001);

    return hit;
  }

  function coordinates({ x, y, z }: T.Vector3): Vec {
    return [x, y, z];
  }

  function pick(x: number, y: number) {
    const hit = hitAt(x, y);
    return hit && coordinates(hit.point);
  }

  function inspect(x: number, y: number) {
    const hit = hitAt(x, y);
    if (!hit) return null;

    return { point: coordinates(hit.point), id: hit.object.containerIds?.[hit.faceIndex] };
  }

  function project(x: number, y: number, z: number): Pixel | null {
    const p = new T.Vector3(x, y, z).project(camera);
    if (p.z < 0 || p.z > 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1) return null;

    return [((p.x + 1) * canvas.clientWidth) / 2, ((1 - p.y) * canvas.clientHeight) / 2];
  }

  function dispose() {
    stop.abort();
    for (const tile of tiles) tile.loading?.abort();
    clearTimeout(refreshTimer);
    scene.children.slice().forEach(unload);
    for (const shader of surfaces.values()) {
      for (const map of [shader.uniforms.surfaceMap.value, shader.uniforms.detailMap?.value]) {
        if (!map) continue;
        map.image.close();
        map.dispose();
      }

      shader.dispose();
    }

    surfaces.clear();
    skins?.dispose();
    material.dispose();
    quad.geometry.dispose();
    quad.material.dispose();
    unclipped.dispose();
    shadowMap.dispose();
    shadowMaterial.dispose();
    frame.dispose();
    farFrame.dispose();
    distant?.dispose();
    clearPreview();
    renderer.dispose();
  }

  function openDistance(origin: T.Vector3, dir: T.Vector3, max: number, blockedBelow = 0) {
    ray.set(origin, dir);
    ray.far = max;
    const hit = trace(scene.children, ray, u.cut.value, true, blockedBelow);
    ray.far = Infinity;

    return hit?.distance ?? max;
  }

  function face(eye: Vec, yaw: number) {
    const origin = new T.Vector3(...eye);
    const spaces = Array.from({ length: 20 }, (_, i) => {
      const a = yaw + (i * Math.PI) / 10;

      return openDistance(origin, new T.Vector3(Math.sin(a), -0.07, -Math.cos(a)).normalize(), 14);
    });
    const scores = spaces.map(
      (v, i) =>
        v + 0.46 * (entry(spaces, (i + 1) % 20) + entry(spaces, (i + 19) % 20)) + 1.7 * Math.cos((i * Math.PI) / 10),
    );

    return yaw + (scores.indexOf(Math.max(...scores)) * Math.PI) / 10;
  }

  function seesContainer(eye: Vec, target: Point & { id: number }) {
    const origin = new T.Vector3(...eye);
    const dir = new T.Vector3(target.x, target.y, target.z).sub(origin);
    const length = dir.length();
    ray.set(origin, dir.normalize());
    ray.far = length + 0.1;
    const hit = trace(scene.children, ray, u.cut.value);
    ray.far = Infinity;

    return hit?.object.containerIds?.[hit.faceIndex] === target.id;
  }

  function clear(eye: Vec, p: Point) {
    const origin = new T.Vector3(...eye),
      dir = new T.Vector3(p.x, p.y + 0.48, p.z).sub(origin);
    const d = dir.length();

    return openDistance(origin, dir.normalize(), d, d - 0.68) >= d - 0.68;
  }

  function step(from: Vec, to: Vec) {
    const origin = new T.Vector3(...from);
    origin.y += 0.92;
    const delta = new T.Vector3(to[0] - from[0], 0, to[2] - from[2]);
    const d = delta.length();
    if (d < 0.0001) return to;

    return openDistance(origin, delta.normalize(), d + 0.1, d + 0.1) >= d + 0.1 ? to : from;
  }

  return {
    get modelCount() {
      return modelCount;
    },
    get precise() {
      return precise;
    },
    get overviewFloors() {
      return distant?.floors;
    },
    get overviewUnavailable() {
      return missingOverview;
    },
    get previewing() {
      return !!preview && blend.value > 0;
    },
    get hasOverview() {
      return !!distant;
    },
    get streaming() {
      return pendingUploads.length > 0 || !!skins?.streaming;
    },
    get worldStatus() {
      return world ? 1 : worldError ? -1 : 0;
    },

    setSourceOnly(value: boolean) {
      sourceOnly = precise && value;
      invalidate();
    },
    simplified,
    start,
    draw,
    pick,
    inspect,
    seesContainer,
    project,
    dispose,
    face,
    clear,
    step,
  };
}
