import { readWorld, worldFile, worldMaterials } from './world.js';
import { localModels } from './local-models.js';
import { containerBatches, remainingFurniture, floorPositions } from './containers.js';
import { createRoomLoader } from './room-worker.js';
import { buildIndex, createScene, createTracer } from './scene-index.js';
import { foundations, nestSurface } from './foundations.js';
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
uniform float cut, light, reach;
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
 if(v.z>=1.||max(abs(v.x-.5),abs(v.y-.5))>.49)return 1.;
 float lit=0.;
 for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
  float depth=texture2D(occluders,v.xy+vec2(float(i),float(j))/768.).r;
  lit+=step(v.z-.00032,depth);
 }
 return .22+lit*.0866667;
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
 float warmth=light*(.095+1.18*lambert)/(1.+.235*r*r);
 if(light>0.&&r<15.)warmth*=shadow(pos,n);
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
 gl_FragColor=vec4(mix(col,vec3(.063,.11,.136),haze),1.);
}`;

// Depth discontinuities give contact shadows without a light per room.
const postShader = `
varying vec2 v;
uniform sampler2D image,depth;
uniform vec2 pixel;
float z(vec2 p){return .045/(1.-texture2D(depth,p).r*(1.-.045/120.));}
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
 vec3 color=texture2D(image,v).rgb*(1.-shade*.062)*(1.-.99*dot(p,p));
 gl_FragColor=vec4(color,1.);
}`;

/**
 * @typedef {import('./scene-index.js').RoomMesh} RoomMesh
 * @typedef {Omit<T.Scene, 'children' | 'background'> & {children: RoomMesh[], background: T.Color}} RoomScene
 * @typedef {T.Raycaster & import('./scene-index.js').Caster & {
 *   setFromCamera(coords: Pick<T.Vector2, 'x' | 'y'>, camera: T.PerspectiveCamera): void
 * }} RoomCaster
 * @typedef {import('./room-worker.js').Batch} Batch
 * @typedef {import('./containers.js').Furniture} Furniture
 * @typedef {import('./world.js').Shader & T.ShaderMaterial} Surface
 * @typedef {import('./world.js').Texture & T.Texture} Skin
 * @typedef {NonNullable<Awaited<ReturnType<typeof localModels>>>} LoadedModels
 * @typedef {LoadedModels & Partial<Pick<Extract<LoadedModels, {textures: unknown}>, 'textures'>>} Models
 * @typedef {NonNullable<Awaited<ReturnType<typeof readWorld>>>} World
 * @typedef {{name: string, x: number, z: number, size: number, margin: number,
 *   loading?: boolean, staged?: boolean, error?: boolean, meshes?: RoomMesh[], dist?: number}} Tile
 * @typedef {{tile: Tile, batches: Batch[], index: number}} Upload
 * @typedef {{x: number, y: number, z: number}} Point
 * @typedef {{xyz: Batch['xyz'], indices: Batch['indices'], spatial?: Batch['spatial']}} Cap
 * @typedef {[string, number, number, number, number?, number?]} FileEntry
 */

/** @param {string} name */
const asset = (name) => new URL('../data/v0.4/' + name, import.meta.url);

/**
 * @param {HTMLCanvasElement} canvas
 * @param {number} tier
 * @param {import('./foundations.js').Terrain} terrain
 * @param {() => void} invalidate
 * @param {(phase: 'missing' | 'loading' | 'ready') => void} status
 * @param {import('./foundations.js').Ground} ground
 * @param {import('./containers.js').Container[]} containers
 * @param {ReadonlySet<number> | null} modelIds
 */
export function dungeon(canvas, tier, terrain, invalidate, status, ground, containers, modelIds) {
  const context = canvas.getContext('webgl2', { alpha: false, antialias: false });
  if (!context || !window.DecompressionStream) throw Error('WebGL 2');
  const renderer = new T.WebGLRenderer({ canvas, context, alpha: false, antialias: false });
  // Only add() populates this scene. It assigns an index and computes bounds for every mesh.
  const scene = /** @type {RoomScene} */ (new T.Scene()),
    camera = new T.PerspectiveCamera(fov, 1, 0.045, 120);
  scene.background = new T.Color(0.063, 0.11, 0.136);
  const spatialScene = createScene();
  const trace = createTracer(spatialScene);
  const viewProjection = new T.Matrix4();
  const lamp = new T.Vector3(),
    // All objects passed to trace() are indexed triangle meshes with face indices.
    ray = /** @type {RoomCaster} */ (new T.Raycaster());
  const u =
    /** @type {{lamp: {value: T.Vector3}, light: {value: number}, cut: {value: number},
     * reach: {value: number}, occluders: {value: T.DepthTexture | null}, lightVP: {value: T.Matrix4}}} */ ({
      lamp: { value: lamp },
      light: { value: 4 },
      cut: { value: 80 },
      reach: { value: 31 },
    });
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
    fragmentShader:
      'varying vec3 pos; uniform float cut; void main(){if(pos.y>cut)discard;gl_FragColor=vec4(1.);}',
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
      },
      vertexShader: 'varying vec2 v; void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: postShader,
    }),
  );
  post.add(quad);

  /**
   * @param {Batch['xyz']} xyz
   * @param {Batch['indices']} index
   * @param {number} kind
   * @param {RoomMesh[] | null} [owner]
   * @param {Batch['spatial'] | null} [spatial]
   */
  function add(xyz, index, kind, owner, spatial = buildIndex(xyz, index)) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(xyz, 3));
    g.setAttribute('kind', new T.BufferAttribute(new Uint8Array(xyz.length / 3).fill(kind), 1));
    g.setIndex(new T.BufferAttribute(index, 1));
    g.computeBoundingSphere();
    const mesh = /** @type {RoomMesh} */ (new T.Mesh(g, material));
    mesh.spatial = spatial;
    scene.add(mesh);
    spatialScene.invalidate();
    owner?.push(mesh);

    return mesh;
  }

  let precise = false,
    sourceOnly = false;
  /** @type {[T.BufferGeometry['attributes'][string], number[]][]} */
  const solids = [];

  /** @param {number[]} backing */
  function buildFoundations(backing) {
    const floor = floorPositions(terrain, containers),
      indices = [];
    for (let i = 0; i < terrain.faces.length && terrain.faces[i] * 3 < floor.length; i += 4) {
      const a = terrain.faces[i],
        b = terrain.faces[i + 1],
        c = terrain.faces[i + 2];
      /** @param {number} offset */
      const center = (offset) =>
        (floor[3 * a + offset] + floor[3 * b + offset] + floor[3 * c + offset]) / 3;
      if (tier !== 1 || !nestSurface(tier, center(0), center(1), center(2))) indices.push(a, b, c);
    }

    // Tier-wide floor and seam buffers otherwise survive both frustum tests,
    // even when the torch only reaches a small portion of the floor.
    /**
     * @param {ArrayLike<number>} xyz
     * @param {ArrayLike<number>} faces
     * @param {boolean} infill
     */
    function addFloor(xyz, faces, infill) {
      /** @type {Map<number, number[]>} */
      const cells = new Map();
      for (let i = 0; i < faces.length; i += 3) {
        const a = 3 * faces[i],
          b = 3 * faces[i + 1],
          c = 3 * faces[i + 2];
        const x = Math.floor((xyz[a] + xyz[b] + xyz[c]) / 72);
        const z = Math.floor((xyz[a + 2] + xyz[b + 2] + xyz[c + 2]) / 72);
        const key = x * 4096 + z;
        if (!cells.has(key)) cells.set(key, []);
        const cell = /** @type {number[]} */ (cells.get(key));
        for (let j = i; j < i + 3; j++) {
          const k = 3 * faces[j];
          cell.push(xyz[k], xyz[k + 1], xyz[k + 2]);
        }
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
      for (let i = 0; i < backing.length; i += 2)
        slab.set([backing[i] / 100, -0.065, backing[i + 1] / 100], (3 * i) / 2);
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

    for (const [v, k] of /** @type {[number[], number][]} */ ([
      [mound, 8],
      [core, 1],
    ])) {
      if (!v.length) continue;
      const mesh = add(
        new Float32Array(v),
        Uint32Array.from({ length: v.length / 3 }, (_, i) => i),
        k,
        null,
        null,
      );
      mesh.derived = mesh.infill = true;
      solids.push([mesh.geometry.attributes.position, v]);
    }
  }

  /** @type {number | undefined} */
  let lastTop;

  /** @param {number} cut */
  function trimSolids(cut) {
    if (!solids.length) return;
    const top = Math.min(5, cut);
    if (lastTop === top) return;
    lastTop = top;
    for (const [pos, src] of solids) {
      for (let i = 1; i < src.length; i += 3) pos.array[i] = top > 0 ? Math.min(top, src[i]) : src[i];
      pos.needsUpdate = true;
    }
  }

  const stop = new AbortController();
  const loader = createRoomLoader(tier, stop.signal);
  /** @type {Tile[]} */
  let tiles = [],
    lastKey = '',
    busy = 0,
    /** @type {Tile[]} */
    wanted = [],
    failed = false;
  let generation = 0;
  /** @type {number | undefined} */
  let previousX,
    /** @type {number | undefined} */
    previousZ;
  /** @type {Upload[]} */
  const pendingUploads = [];
  // Batch nearby disk/worker completions. Input and Live still draw immediately.
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let refreshTimer,
    /** @type {string | undefined} */
    lastView;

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
  /** @param {boolean} active */
  function publish(active) {
    // Avoid redrawing the whole scene for each small group on initial load.
    const limit = active ? 16 : world ? 480 : 128;
    let count = 0;
    while (pendingUploads.length && count < limit) {
      const entry = pendingUploads[0];
      const { tile, batches } = entry;
      if (!wanted.includes(tile)) {
        tile.staged = false;
        tile.meshes?.forEach(unload);
        delete tile.meshes;
        pendingUploads.shift();
        continue;
      }

      tile.meshes ??= [];
      while (entry.index < batches.length && count < limit) {
        const batch = batches[entry.index++];
        const { xyz, indices, kind, spatial } = batch;
        const mesh = add(xyz, indices, batch.st && kind === 11 ? 13 : kind, tile.meshes, spatial);
        // worldRoom always supplies a complete material together with UVs.
        if (batch.st) {
          mesh.geometry.setAttribute('uv', new T.BufferAttribute(batch.st, 2));
          mesh.geometry.setDrawRange(0, /** @type {number} */ (batch.count));
          mesh.scenery = /** @type {import('./rooms.js').Material} */ (batch);
        }

        mesh.sectionKind = kind;
        count++;
      }

      if (entry.index === batches.length) {
        if (!precise && (beyondRooms(tile.x, tile.z) || beyondRooms(tile.x + 64, tile.z + 64)))
          fromPlan(tile, true);
        tile.staged = false;
        pendingUploads.shift();
      }
    }

    if (count) generation++;
    if (pendingUploads.length) invalidate();
    pump();
  }

  /** @param {string} name */
  async function get(name) {
    const r = await fetch(asset(name), { signal: stop.signal });
    if (!r.ok) throw Error(name);

    return r;
  }

  /** @type {Map<number, Surface>} */
  const surfaces = new Map();
  /** @type {number | null} */
  let modelCount = null;

  /** @type {World | null | undefined} */
  let world,
    /** @type {ReturnType<typeof worldMaterials> | undefined} */
    skins,
    worldError = false;

  /** @param {ImageBitmap} bitmap */
  function texture(bitmap) {
    const map = /** @type {Skin} */ (new T.Texture(bitmap));
    map.wrapS = map.wrapT = T.RepeatWrapping;
    map.flipY = false;
    map.needsUpdate = true;

    return map;
  }

  /**
   * @param {import('./world.js').Texture} map
   * @param {import('./world.js').Texture | null} detail
   * @param {import('./world.js').UV} uv
   * @param {number} clip
   */
  function scenery(map, detail, uv, clip) {
    return /** @type {Surface} */ (
      new T.ShaderMaterial({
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
      })
    );
  }

  /** @param {Models} local */
  function loadModels(local) {
    modelCount = local.found.size;
    // localModels supplies streaming textures only when the world loader is active.
    if (local.textures)
      /** @type {ReturnType<typeof worldMaterials>} */ (skins).containers(
        /** @type {[string, (string | null)?][]} */ (local.textures),
      );
    for (const [id, bitmap] of local.images) {
      if (id < 0) continue;
      const map = texture(bitmap);
      const detail = local.images.get(-id - 1);
      const shader = /** @type {Surface} */ (
        new T.ShaderMaterial({
          side: T.DoubleSide,
          uniforms: {
            ...u,
            surfaceMap: { value: map },
            ...(detail ? { detailMap: { value: texture(detail) } } : {}),
          },
          vertexShader,
          fragmentShader,
          defines: { LOCAL_MODEL: 1, ...(detail ? { SURFACE_DETAIL: 1 } : {}) },
        })
      );
      surfaces.set(id, shader);
    }

    for (const batch of local.batches) {
      const mesh = add(batch.xyz, batch.indices, batch.kind);
      mesh.geometry.setAttribute('uv', new T.BufferAttribute(batch.st, 2));
      if (local.textures && batch.texture >= 0) mesh.scenery = { surface: -batch.texture - 1 };
      else mesh.localSurface = surfaces.get(batch.texture);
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
    const [files, furniture, backing] = /** @type {[FileEntry[], Furniture, number[]]} */ (
      world
        ? [world.tiles, { instances: [] }, []]
        : await Promise.all(
            ['rooms', 'furniture', 'backing'].map(async (name) =>
              (await get(name + '-' + tier + '.json')).json(),
            ),
          )
    );
    if (stop.signal.aborted) return;
    precise = !!world || files[0]?.[4] === 32;
    if (!world) buildFoundations(backing);

    let local;
    try {
      local = await localModels(tier, modelIds, stop.signal, !!world);
    } catch {
      modelCount = -1;
    }

    if (stop.signal.aborted) {
      if (local) for (const bitmap of local.images.values()) bitmap.close();

      return;
    }

    if (local) {
      loadModels(local);
      furniture.instances = furniture.instances.filter(
        ([, ...matrix]) => !local.furniture.has(matrix.join()),
      );
    } else {
      for (const { xyz, indices, material, owners } of containerBatches(containers)) {
        const mesh = add(new Float32Array(xyz), new Uint32Array(indices), material);
        mesh.derived = !world;
        mesh.containerIds = new Uint32Array(owners);
      }
    }

    if (!world)
      for (const { xyz, indices, material } of furnitureBatches(
        remainingFurniture(furniture, containers),
      ))
        add(new Float32Array(xyz), new Uint32Array(indices), material).derived = true;
    tiles = files.map(([name, x, z, , size = 64, margin = 0]) => ({ size, name, x, z, margin }));
    lastKey = '';
    repaint();
  };

  /** @param {RoomMesh} mesh */
  function unload(mesh) {
    scene.remove(mesh);
    spatialScene.invalidate();
    mesh.geometry.dispose();
  }

  /** @param {Tile} tile */
  function fromPlan(tile, edgeOnly = false) {
    if (!edgeOnly) tile.meshes = [];
    for (const [kind, v] of reliefTile(terrain, tile.x, tile.z, edgeOnly)) {
      // Furniture has its own layer even when room geometry is unavailable.
      if (kind === 4 || kind === 5) continue;
      const indices = Uint32Array.from({ length: v.length / 3 }, (_, i) => i);
      const surface = add(new Float32Array(v), indices, kind, tile.meshes);
      if (kind === 0) surface.sectionKind = 0;
    }
  }

  /**
   * @param {number} x
   * @param {number} z
   */
  function simplified(x, z) {
    return (
      (!precise && beyondRooms(x, z)) ||
      tiles.some(
        (t) =>
          (t.error || t.name === 'relief') &&
          x >= t.x &&
          x < t.x + t.size &&
          z >= t.z &&
          z < t.z + t.size,
      )
    );
  }

  /** @param {Tile} tile */
  async function load(tile) {
    busy++;
    tile.loading = true;
    try {
      const r = world ? await worldFile(tile.name, stop.signal) : await get(tile.name);
      const payload = await r.arrayBuffer();
      if (stop.signal.aborted || !wanted.includes(tile)) return;
      const batches = await loader.decode(payload, world?.contacts?.[tile.name]);
      if (stop.signal.aborted || !wanted.includes(tile)) return;
      tile.staged = true;
      pendingUploads.push({ tile, batches, index: 0 });
    } catch {
      if (!stop.signal.aborted) {
        tile.error = true;
        if (world) tile.meshes = [];
        else fromPlan(tile);
      }
    } finally {
      busy--;
      tile.loading = false;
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
      else load(tile);
    }

    failed = wanted.some((t) => t.error);
    status(
      failed || skins?.missing
        ? 'missing'
        : wanted.some((t) => !t.meshes || t.staged)
          ? 'loading'
          : 'ready',
    );
  }

  /**
   * @param {number} x
   * @param {number} z
   * @param {number} reach
   */
  function stream(x, z, reach) {
    const key = [Math.floor(x / 3), Math.floor(z / 3), reach].join();
    if (key === lastKey || !tiles.length) return;
    lastKey = key;
    for (const t of tiles) {
      t.dist = Math.hypot(
        Math.max(0, Math.abs(t.x + t.size / 2 - x) - t.size / 2),
        Math.max(0, Math.abs(t.z + t.size / 2 - z) - t.size / 2),
      );
      t.dist = Math.max(0, t.dist - t.margin);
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
    /** @param {Tile & {dist: number}} t */
    const priority = (t) =>
      t.dist === 0
        ? 0
        : t.dist +
          Math.hypot(t.x + t.size / 2 - x - dx * scale, t.z + t.size / 2 - z - dz * scale) * 0.35;
    // The pass above sets a distance for every tile before prioritization.
    wanted = /** @type {(Tile & {dist: number})[]} */ (tiles)
      .filter((t) => t.dist < reach + (world ? 4 : 9))
      .sort((a, b) => priority(a) - priority(b));
    pump();
  }

  /** @type {RoomMesh | null | undefined} */
  let lid,
    /** @type {number | undefined} */
    lastCut,
    sectionKey = '',
    slicing = false,
    /** @type {{key: string, cut: number} | undefined} */
    requestedSection;

  /**
   * @param {Cap} cap
   * @param {number} cut
   * @param {string} key
   */
  function replaceLid({ xyz, indices, spatial }, cut, key) {
    if (lid) unload(lid);
    lid = indices.length ? add(xyz, indices, 7, null, spatial) : null;
    if (lid) lid.visible = false;
    lastCut = cut;
    sectionKey = key;
  }

  /**
   * @param {number} cut
   * @param {number[]} eye
   */
  function closeWalls(cut, eye) {
    const layers = [];
    // Keep one neighbourhood while panning, rather than rebuilding on every
    // change in distance to a single batch at the edge of the view.
    const cx = Math.round(eye[0] / 12) * 12,
      cz = Math.round(eye[2] / 12) * 12;
    if (cut < 45 && eye[1] > cut) {
      for (const mesh of scene.children) {
        if (!(/** @type {(number | undefined)[]} */ ([0, 3, 4]).includes(mesh.sectionKind))) continue;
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
      xyz: m.geometry.attributes.position.array,
      faces: m.scenery ? m.geometry.index.array.subarray(0, m.scenery.count) : m.geometry.index.array,
      kind: /** @type {number} */ (m.sectionKind),
    }));
    // Always render the requested plane. A cap belongs to one height and
    // neighbourhood only. Coalesce edits while the worker is busy and let
    // the next frame request the newest plane if it changed in flight.
    if (!world && lastCut === undefined) {
      replaceLid(sectionCaps(parts, cut), cut, key);

      return true;
    }

    const current = () =>
      !stop.signal.aborted && requestedSection?.key === key && requestedSection.cut === cut;
    slicing = true;
    loader
      .section(parts, cut)
      .then(([section]) => {
        if (current()) replaceLid(section, cut, key);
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

  /** @type {string | undefined} */
  let previousShadow;
  const pose = new T.Matrix4();

  /**
   * @param {number[]} eye
   * @param {number} yaw
   * @param {number} pitch
   * @param {number} cut
   * @param {boolean} torch
   * @param {boolean} orbit
   * @param {boolean} active
   */
  function draw(eye, yaw, pitch, cut, torch, orbit, active, aerial = false, probe = false) {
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

    if (world) {
      const view = [...eye, yaw, pitch, cut, torch, orbit, aerial, sourceOnly, w, h, W, H].join();
      if (!probe && view === lastView && !pendingUploads.length) return;
      lastView = view;
      if (skins?.missing) status('missing');
    }

    camera.near = 0.045;
    camera.far = 120;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    camera.position.set(.../** @type {[number, number, number]} */ (eye));
    camera.rotation.set(pitch, -yaw, 0, 'YXZ');
    const reach = world
      ? orbit || aerial
        ? 37
        : 23
      : precise
        ? orbit || aerial
          ? 44
          : 26
        : orbit || aerial
          ? 68
          : 35;
    u.cut.value = cut;
    u.reach.value = reach;
    requestedSection = undefined;
    scene.background.setRGB(0.063, 0.11, 0.136);
    lamp.set(-0.36, 0.29, -0.28).applyQuaternion(camera.quaternion).add(camera.position);
    u.light.value = torch ? (orbit || aerial ? 31 : 4.1) : 0;
    stream(eye[0], eye[2], reach);
    if (pendingUploads.length) publish(active);
    const slicingVisible = !sourceOnly && cut < 45 && eye[1] > cut;
    const showLid = slicingVisible && closeWalls(cut, eye);
    trimSolids(cut);
    const nearMeshes = spatialScene.select(
      scene.children,
      eye,
      cut,
      reach,
      aerial,
      !!(sourceOnly || world),
      lid,
    );
    for (const m of nearMeshes) {
      m.material = m.localSurface ?? (m.spatial && m.spatial.bounds[4] <= cut ? unclipped : material);
    }

    if (torch) {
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
          m.material =
            /** @type {Surface | null} */ (
              skins.material(m.scenery.surface, /** @type {number} */ (m.range))
            ) ?? m.material;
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

  /**
   * @param {number} x
   * @param {number} y
   */
  function hitAt(x, y) {
    ray.setFromCamera({ x, y }, camera);
    const hit = trace(scene.children, ray, u.cut.value + 0.0001);

    return hit;
  }

  /**
   * @param {number} x
   * @param {number} y
   */
  function pick(x, y) {
    return hitAt(x, y)?.point.toArray();
  }

  /**
   * @param {number} x
   * @param {number} y
   */
  function inspect(x, y) {
    const hit = hitAt(x, y);
    if (!hit) return null;

    return { point: hit.point.toArray(), id: hit.object.containerIds?.[hit.faceIndex] };
  }

  /**
   * @param {number} x
   * @param {number} y
   * @param {number} z
   * @returns {import('./comparison.js').Pixel | null}
   */
  function project(x, y, z) {
    const p = new T.Vector3(x, y, z).project(camera);
    if (p.z < 0 || p.z > 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1) return null;

    return [((p.x + 1) * canvas.clientWidth) / 2, ((1 - p.y) * canvas.clientHeight) / 2];
  }

  function dispose() {
    stop.abort();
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
    renderer.dispose();
  }

  /**
   * @param {T.Vector3} origin
   * @param {T.Vector3} dir
   * @param {number} max
   */
  function openDistance(origin, dir, max, blockedBelow = 0) {
    ray.set(origin, dir);
    ray.far = max;
    const hit = trace(scene.children, ray, u.cut.value, true, blockedBelow);
    ray.far = Infinity;

    return hit?.distance ?? max;
  }

  /**
   * @param {number[]} eye
   * @param {number} yaw
   */
  function face(eye, yaw) {
    const origin = new T.Vector3(...eye);
    const spaces = Array.from({ length: 20 }, (_, i) => {
      const a = yaw + (i * Math.PI) / 10;

      return openDistance(origin, new T.Vector3(Math.sin(a), -0.07, -Math.cos(a)).normalize(), 14);
    });
    const scores = spaces.map(
      (v, i) =>
        v + 0.46 * (spaces[(i + 1) % 20] + spaces[(i + 19) % 20]) + 1.7 * Math.cos((i * Math.PI) / 10),
    );

    return yaw + (scores.indexOf(Math.max(...scores)) * Math.PI) / 10;
  }

  /**
   * @param {number[]} eye
   * @param {Point & {id: number}} target
   */
  function seesContainer(eye, target) {
    const origin = new T.Vector3(...eye);
    const dir = new T.Vector3(target.x, target.y, target.z).sub(origin);
    const length = dir.length();
    ray.set(origin, dir.normalize());
    ray.far = length + 0.1;
    const hit = trace(scene.children, ray, u.cut.value);
    ray.far = Infinity;

    return hit?.object.containerIds?.[hit.faceIndex] === target.id;
  }

  /**
   * @param {number[]} eye
   * @param {Point} p
   */
  function clear(eye, p) {
    const origin = new T.Vector3(...eye),
      dir = new T.Vector3(p.x, p.y + 0.48, p.z).sub(origin);
    const d = dir.length();

    return openDistance(origin, dir.normalize(), d, d - 0.68) >= d - 0.68;
  }

  /**
   * @param {number[]} from
   * @param {number[]} to
   */
  function step(from, to) {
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
    get streaming() {
      return pendingUploads.length > 0 || !!skins?.streaming;
    },
    get worldStatus() {
      return world ? 1 : worldError ? -1 : 0;
    },
    /** @param {boolean} value */
    setSourceOnly(value) {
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
