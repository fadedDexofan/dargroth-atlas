import type { Container } from './containers.js';
import { entry, required } from './entry.js';
import { chamber, floorPositions, navigationHeight, transform } from './containers.js';
import { carriers, openShelves } from './supports.js';
import { navigation, type WalkProfiles } from './walk.js';
import { createCore } from './core.js';

export type Prop = [
  kind: string,
  x: number,
  z: number,
  y: number,
  width: number,
  depth: number,
  height: number,
  angle: number,
  id: number,
];
// The root is on the floor ring. Both cameras aim at the suspension axis
// (Bell_Body), keeping the shaft out of the walking and elevation queries.
export function suspendedAnchors(props: Prop[]) {
  const anchors = new Map<number | string, number>();
  for (const [kind, , , base, , , , , id] of props) {
    if (kind === 'bell') anchors.set(id, (base + 324) / 100);
  }
  return anchors;
}

export type Survey = {
  clip: Record<number, number[]>;
  walk?: Record<number, number[]>;
  slopes: Record<number, number[]>;
  stairs: number[][];
  tiles: number[][];
  deck: number[];
  walls: number[][];
  caps: number[];
  altar?: number[][];
  shafts?: number[][];
  grilleSeams?: number[];
  reliefFloor?: number[];
  brokenFloor?: { deck: number[]; rims: number[][] };
  fallenDeck?: number[];
  // Offsets and XZ signatures reference backing (cm). Replacement
  // [corner, X, Z, Y] records and extra XZY triangles use deck units (mm).
  backingEdges?: { offset: number; source: number[]; corners: number[][]; fill: number[] }[];
  outcrops?: { rings: number[][]; caps: number[] };
};
export type Surface = {
  xyz: Float32Array;
  faces: Uint32Array;
  floorCount: number;
  walk?: WalkProfiles;
  wallStart: number;
  propStart: number;
  propVertex: number;
  altarEnd?: number;
  diagram?: Float32Array;
  frames: Map<number, NonNullable<ReturnType<typeof chamber>>>;
  sections: [id: number, first: number, last: number][];
};
export type View = {
  X: number;
  Y: number;
  cos: number;
  sin: number;
  tilt: number;
  rise: number;
  stretch: number;
  scale: number;
  ox: number;
  oy: number;
  detailScale?: number;
};

const corners = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
] as const;

const wallCentimetres = 110;
type CabinetCuts = Map<number, { start: number; end: number; height: (y: number) => number }>;

// Keep mounted doors in proportion to the 2.8 m Orbit cut. Tall standing
// storage ends 10 cm below the schematic wall. Scale each cabinet as one
// piece around its lowest corner, including slightly tilted floor contacts.
function cutCabinet(cuts: CabinetCuts, id: number, xyz: number[], start: number, wallBase?: number) {
  let base = wallBase ?? Infinity;
  let scale = wallCentimetres / 280;
  if (wallBase === undefined) {
    let top = -Infinity;
    for (let i = start + 2; i < xyz.length; i += 3) {
      const y = Math.fround(required(xyz[i]));
      base = Math.min(y, base);
      top = Math.max(y, top);
    }
    if ((top - base) * 100 <= wallCentimetres) return;
    scale = (wallCentimetres - 10) / (100 * (top - base));
  }
  cuts.set(id, { start, end: xyz.length, height: (y) => base + (y - base) * scale });
}

// Orthographic depth buffer. The same depth serves rendering and picking,
// including on WebViews without WebGL. Coordinates in metres: right, down, Y.
export function terrain(
  data: number[][],
  mask: number[],
  survey: Survey,
  props: Prop[] = [],
  backing: number[] = [],
  containers: Container[] = [],
  cabinets?: CabinetCuts,
  diagramFaces?: number[],
): Surface {
  const xyz: number[] = [],
    faces: number[] = [];

  function point(u: number, v: number, h: number) {
    xyz.push(u / 100, v / 100, h / 100);

    return xyz.length / 3 - 1;
  }

  function polygon(xy: number[], h: number, ys: number[] | null | undefined, kind: number) {
    const base = xyz.length / 3;
    for (let j = 0; j < xy.length; j += 2) {
      const i = point(entry(xy, j), entry(xy, j + 1), ys?.[j / 2] ?? h);
      if (i >= base + 2) faces.push(base, i - 1, i, kind);
    }
  }

  const walk: WalkProfiles = new Map();
  for (const i of mask) {
    const clipped = survey.clip[i];
    if (clipped) {
      for (let j = 0; j < clipped.length; j += 9) {
        const start = xyz.length / 3;
        for (let k = j; k < j + 9; k += 3) point(entry(clipped, k), entry(clipped, k + 1), entry(clipped, k + 2));
        faces.push(start, start + 1, start + 2, 0);
      }

      continue;
    }

    const row = entry(data, i);
    const start = faces.length;
    polygon(row.slice(2), entry(row, 0), survey.slopes[i], 0);
    const profile = survey.walk?.[i];
    if (profile && start < faces.length) walk.set(start, { end: faces.length, profile });
  }

  const floorCount = xyz.length;
  for (const step of survey.stairs) polygon(step.slice(1), entry(step, 0), null, 1);
  const deckStart = xyz.length / 3;
  for (const ring of survey.tiles) {
    for (let j = 0; j < ring.length; j += 2) point(entry(ring, j), entry(ring, j + 1), 0);
  }

  for (let i = 0; i < survey.deck.length; i += 3) {
    for (let k = 0; k < 3; k++) faces.push(deckStart + entry(survey.deck, i + k));
    faces.push(4);
  }

  // Same recessed support as the room renderer. Never extend the navigation
  // range (floorCount) or infer a floor across a shaft from its outline.
  for (let j = 0; j < backing.length; j += 6) {
    const base = xyz.length / 3;
    for (let i = j; i < j + 6; i += 2) point(entry(backing, i), entry(backing, i + 1), -6.5);
    faces.push(base, base + 1, base + 2, 4);
  }

  // The 56 FloorWood meshes in the two lower rooms on tier I cover
  // these rectangles exactly. Identify each room by a permanent fixture.
  if (props.some(([kind, , , , , , , , id]) => kind === 'table' && id === 255881))
    polygon([24550, 18850, 25750, 18850, 25750, 19650, 24550, 19650], -1300, null, 4);
  if (props.some(([kind, , , , , , , , id]) => kind === 'bed' && id === 291895))
    polygon([24150, 20050, 24950, 20050, 24950, 20850, 24150, 20850], -400, null, 4);
  function sides(ring: number[], high: number, low: number, target: number[]) {
    const base = xyz.length / 3;
    for (let i = 0; i < ring.length; i += 2) {
      const x = entry(ring, i);
      const z = entry(ring, i + 1);
      const a = point(x, z, high);
      point(x, z, low);
      const b = i + 2 === ring.length ? base : a + 2;
      target.push(a, b, b + 1, 2, a, b + 1, a + 1, 2);
    }
  }

  function walls(rings: number[][], caps: number[], target: number[]) {
    const start = xyz.length / 3;
    for (const ring of rings) sides(ring, wallCentimetres, 0, target);
    for (let i = 0; i < caps.length; i += 3) {
      for (let k = 0; k < 3; k++) target.push(start + entry(caps, i + k) * 2);
      target.push(3);
    }
  }

  if (diagramFaces && survey.fallenDeck) {
    const deck = survey.fallenDeck;
    for (let i = 0; i < deck.length; i += 9) {
      const first = xyz.length / 3;
      for (let j = 0; j < 9; j++) xyz.push(entry(deck, i + j) / 1000);
      diagramFaces.push(first, first + 1, first + 2, 0);
    }
  }
  // Neither the grille rims nor the ground beneath gaps in the navigation
  // mesh grant new Walk paths. Draw these surfaces only in the relief.
  if (diagramFaces && backing.length) {
    for (const seams of [survey.grilleSeams, survey.reliefFloor]) {
      if (!seams) continue;
      for (let i = 0; i < seams.length; i += 6) {
        const first = xyz.length / 3;
        for (let j = i; j < i + 6; j += 2) point(entry(seams, j), entry(seams, j + 1), 0);
        diagramFaces.push(first, first + 1, first + 2, 4);
      }
    }
  }
  const wallStart = faces.length;
  walls(survey.walls, survey.caps, faces);
  // Only the diagram needs rock profiles and uncapped shaft walls. The
  // exported room mesh already represents these surfaces in 3D.
  if (diagramFaces) {
    for (const [bottom, ...ring] of survey.shafts ?? []) {
      if (bottom === undefined || bottom >= 0 || ring.length < 6 || ring.length % 2) continue;
      // A full-depth extrusion protrudes below the plan at shallow angles.
      sides(ring, 0, Math.max(bottom, -wallCentimetres), diagramFaces);
    }
    // Half-metre slab edges face the opening. They have no cap or floor.
    if (backing.length && survey.brokenFloor) {
      for (const rim of survey.brokenFloor.rims) {
        for (let j = 0; j < rim.length; j += 3) {
          const x = entry(rim, j),
            z = entry(rim, j + 1),
            h = entry(rim, j + 2);
          const top = point(x, z, h);
          point(x, z, h - 50);
          if (j) diagramFaces.push(top - 2, top, top + 1, 2, top - 2, top + 1, top - 1, 2);
        }
      }
    }
    if (survey.outcrops) walls(survey.outcrops.rings, survey.outcrops.caps, diagramFaces);
  }

  const propStart = faces.length,
    propVertex = xyz.length;
  // The capsule and three consoles occupy measured gaps in the navigation
  // surface. Draw their footprints as props, never as walkable floor.
  for (const [cx, cz, ...rim] of survey.altar ?? []) {
    if (cx === undefined || cz === undefined || rim.length < 9 || rim.length % 3) continue;
    const center = point(cx, cz, -5);
    for (let i = 0; i < rim.length; i += 3) {
      const x = entry(rim, i),
        z = entry(rim, i + 1);
      const h = navigationHeight(entry(rim, i + 2) / 100);
      const a = point(x, z, Math.abs(h) < 0.01 ? 0 : h * 100);
      point(x + (cx - x) * 0.12, z + (cz - z) * 0.12, -5);
      const b = i + 3 === rim.length ? center + 1 : a + 2;
      faces.push(a, b, b + 1, 10, a, b + 1, a + 1, 10, center, a + 1, b + 1, 9);
    }
  }
  const altarEnd = faces.length;
  for (const [kind, x, z, y, w, d, h, angle, id] of props) {
    const firstVertex = xyz.length;
    const a = (angle * Math.PI) / 180,
      cos = Math.cos(a),
      sin = Math.sin(a);

    // Build small, oriented solids from collider centres, extents and rotations.
    function box(u: number, v: number, bottom: number, width: number, depth: number, height: number, material: number) {
      const k = xyz.length / 3;
      for (const level of [bottom, bottom + height]) {
        for (const [du, dv] of corners) {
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

    if (kind === 'bell') {
      // Vertical sections through the exported rings, bowl and clapper. Revolve
      // each open profile without capping the shaft or extending floorCount.
      const turn = (profile: [radius: number, height: number, material: number][]) => {
        const count = 24;
        let previous = -1;
        for (const [radius, height, material] of profile) {
          const base = xyz.length / 3;
          for (let i = 0; i < count; i++) {
            const angle = (2 * Math.PI * i) / count;
            point(x + radius * Math.cos(angle), z + radius * Math.sin(angle), y + height);
          }
          if (previous >= 0)
            for (let i = 0; i < count; i++) {
              const j = (i + 1) % count;
              faces.push(previous + i, previous + j, base + j, material, previous + i, base + j, base + i, material);
            }
          previous = base;
        }
      };
      turn([
        [176, -1113, 10],
        [176, 53, 10],
        [182, 62, 15],
        [211, 62, 11],
        [216, 25, 15],
        [221, 0, 12],
        [w / 2, 0, 4],
      ]);
      turn([
        [108, 169, 14],
        [125, 198, 14],
        [125, 209, 13],
        [116, 213, 7],
        [92, 291, 7],
        [87, 314, 13],
        [81, 366, 7],
        [63, 395, 7],
        [33, 426, 13],
        [0, h, 13],
      ]);
      turn([
        [0, 160, 14],
        [16, 174, 14],
        [7, 194, 13],
        [7, 395, 14],
      ]);
      for (const side of [-225, 225]) {
        box(side, 0, -1, 110, 110, 59, 11);
        box(side, 0, 58, 75, 68, 121, 11);
        box(side, 0, 179, 48, 48, 159, 15);
      }
      box(0, 0, 311, 560, 26, 26, 13);
      box(226, -44, 88, 60, 38, 81, 15);
      box(226, -75, 141, 20, 53, 24, 13);
    } else if (kind === 'statue' && w === 100 && d === 100 && h === 288) {
      // The same statue appears on a plinth, a deeper Hall of Heroes
      // pedestal or a wall recess. Only the first two have a separate base.
      if (y === 100 || y === 39) {
        box(0, 0, -y, 134, 134, 19, 11);
        box(0, 0, 19 - y, 110, 110, y - 19, 11);
      } else if (y === -25) {
        box(0, 0, -175, 198, 198, 175, 11);
      }
      box(0, 0, 0, w, d, h, 15);
    } else if (kind === 'table' && w === 144 && d === 22 && h === 95) {
      // WorkbenchRepairArmor and its lamp share the exported table label.
      // The bench collider covers only the narrow frame under the worktop.
      box(0, 0, 0, w, d, h, 5);
      box(0, -45, h, 214, 127, 20, 5);
    } else if (kind === 'table' && w === 35 && d === 33 && h === 38) {
      // Lamp coordinates are relative to the shade, rotated from the bench.
      box(0, 58, -101, 15, 15, 145, 15);
      box(0, 29, 27, 10, 58, 9, 15);
      box(0, 0, 0, w, d, h, 13);
    } else if (kind === 'table' && w === 178 && d === 74 && h === 97) {
      // Workbench_Small has a second, wider collider for the worktop.
      box(0, 0, 0, w, d, 95.5, 5);
      box(0, -1, 95.5, w, 109, 19, 5);
    } else if (kind === 'table' && w === 200 && d === 60 && h === 20) {
      // The plan keeps only the largest collider. These local offsets (cm)
      // come from the matching solids in furniture-N, including raised rooms.
      box(0, 0, 0, w, d, h, 5);
      for (const u of [-80, 80]) box(u, 0, -40, 28, 56, 40, 5);
    } else if (kind === 'table' || kind === 'seat') {
      const top = Math.min(h, 12);
      const base =
        kind === 'table' && (w === 200 || w === 400) && d === 183 && h === 14 ? -86 : Math.max(-95, Math.min(-y, 0));
      box(0, 0, h - top, w, d, top, 5);
      for (const u of [-0.38, 0.38])
        for (const v of [-0.38, 0.38]) {
          box(w * u, d * v, base, 8, 8, h - top - base, 5);
        }
    } else if (kind === 'bed') {
      if (w === 124 && d === 251 && h === 22) {
        for (const u of [-60, 60]) for (const v of [-131, 129]) box(u, v, -25, 14, 14, 25, 9);
      }
      box(0, 0, 0, w, d, h, 9);
      box(0, -0.32 * d, h, 0.76 * w, d * 0.24, 6, 11);
    } else if (kind === 'shelf' && w === 187 && d === 69 && h === 61) {
      // Short technical cabinets have a clear opening between the lower
      // body and the shelf carrying the chest.
      box(0, 0, 0, w, d, h, 5);
      for (const u of [-90, 90]) box(u, 0, h, 6, d, 93 - h, 5);
      box(0, 0, 93, w, d, 6, 5);
    } else if (kind === 'shelf' && (w === 74 || w === 171) && (d === 65 || d === 70) && h === 80) {
      box(0, 0, -19, w, d, h + 19, 5);
    } else if (kind === 'chest' || kind === 'safe' || kind === 'jewel') {
      box(0, 0, 0, w, d, h, 7);
      for (const t of [-0.3, 0.3]) box(0, d * t, h, w + 1, d * 0.085, 3, 13);
    } else {
      box(0, 0, 0, w, d, h, kind === 'statue' ? 15 : 5);
    }
    if (cabinets && kind === 'shelf' && h > wallCentimetres) cutCabinet(cabinets, id, xyz, firstVertex);
  }

  const frames: Surface['frames'] = new Map();

  const sections: Surface['sections'] = [];
  for (const row of containers) {
    const [id, style, m, parts] = row;
    const frame = chamber(row);
    if (!frame) continue;
    frames.set(id, frame);

    // Use the section transform, including mirrored and tilted objects. An
    // arched lid needs just two bevels. Cabinet fronts keep their own offsets.
    function panel(
      x: number,
      y: number,
      z: number,
      width: number,
      height: number,
      depth: number,
      material: number,
      cap = width,
      matrix = m,
    ) {
      const base = xyz.length / 3;
      for (const top of [false, true]) {
        for (const [sx, sz] of corners) {
          const u = (x + (sx * (top ? cap : width)) / 2) / 1000,
            v = (y + (top ? height : 0)) / 1000,
            w = (z + (sz * depth) / 2) / 1000;

          const [px, py, pz] = transform(matrix, u, v, w);
          xyz.push(px, pz, py);
        }
      }

      for (let i = 0; i < 4; i++) {
        const a = base + i,
          b = base + ((i + 1) % 4);
        faces.push(a, b, b + 4, material + 1, b + 4, a + 4, a, material + 1);
      }

      faces.push(base + 4, base + 5, base + 6, material, base + 4, base + 6, base + 7, material);
    }

    const carrier = style === 'jewel' ? carriers.get(id) : undefined;
    if (carrier) {
      const [matrix, solids] = carrier;
      for (const [x, y, z, w, h, d] of solids) panel(x, y, z, w, h, d, 5, w, matrix);
    }
    const first = faces.length;
    const firstVertex = xyz.length;
    for (const [x, y, z, w, h, d] of parts) {
      const base = y - h / 2;
      if (['cupboard', 'wall', 'shelf', 'safe'].includes(style)) {
        // Draw cupboard sections back to their local frame, so a front
        // collider does not appear as a free-standing sheet in oblique views.
        const front = style === 'cupboard' || style === 'shelf';
        // The cabinet frame starts at local Y=0. Only the lowest drawer
        // in each column includes the plinth, even when parts are unsorted.
        const cupboard = style === 'cupboard';
        const bottom = cupboard && !parts.some(([u, v]) => u === x && v < y) ? Math.min(0, base) : base;
        const depth = cupboard ? Math.max(d, 2 * z + d) : front ? Math.max(d, z + d / 2) : d;
        panel(x, bottom, z - (depth - d) / 2, w, y + h / 2 - bottom, depth, front ? 5 : 15);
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
    if (cabinets && m[5] === 1000) {
      if (style === 'shelf' || style === 'wall')
        cutCabinet(cabinets, id, xyz, firstVertex, style === 'shelf' ? 0 : m[7] / 1000);
      else if (style === 'cupboard' || style === 'safe') cutCabinet(cabinets, id, xyz, firstVertex);
    }
  }

  return {
    xyz: Float32Array.from(xyz),
    faces: Uint32Array.from(faces),
    floorCount,
    walk,
    wallStart,
    propStart,
    propVertex,
    altarEnd,
    frames,
    sections,
  };
}

// Keep only floor crates that carry a visible container. Sample the lower
// face in its own frame so a tilted chest can rest across two rotated crates.
function supportCrates(props: Prop[], containers: Container[]) {
  const supports = new Set<number>();
  const crates = props.filter(([kind, , , y]) => kind === 'crate' && Math.abs(y) <= 10);
  if (!crates.length) return supports;
  for (const [, style, m, parts] of containers) {
    if (style !== 'chest' && style !== 'broken' && style !== 'jewel') continue;
    for (const [a, b, c, w, h, d] of parts) {
      const bottom = transform(m, a / 1000, (b - h / 2) / 1000, c / 1000);
      const reach = Math.hypot(w, d) / 20;
      for (const [, x, z, y, width, depth, height, angle, id] of crates) {
        const radius = reach + (width + depth) / 2;
        if (Math.abs(bottom[0] * 100 - x) > radius || Math.abs(bottom[2] * 100 - z) > radius) continue;
        const cos = Math.cos((angle * Math.PI) / 180);
        const sin = Math.sin((angle * Math.PI) / 180);
        for (const u of [-0.5, 0, 0.5])
          for (const v of [-0.5, 0, 0.5]) {
            const [px, py, pz] = transform(m, (a + u * w) / 1000, (b - h / 2) / 1000, (c + v * d) / 1000);
            if (Math.abs(py * 100 - y - height) > 10) continue;
            const dx = px * 100 - x,
              dz = pz * 100 - z;
            if (Math.abs(dx * cos + dz * sin) <= width / 2 && Math.abs(dz * cos - dx * sin) <= depth / 2)
              supports.add(id);
          }
      }
    }
  }
  for (const [id] of containers) supports.delete(id);
  return supports;
}

// Preserve the original navigation surface for walking, altitude and route
// queries. Both overview cameras share a separate, level drawing surface.
export function schematic(
  data: number[][],
  mask: number[],
  survey: Survey,
  props: Prop[],
  containers: Container[],
  backing: number[],
) {
  const supports = supportCrates(props, containers);
  // The tier II short desk collider is one foot of the complete desk.
  if (containers.some(([id, style]) => id === 453833 && style === 'jewel'))
    props = props.filter((p) => p[8] !== 241925);
  const furniture = props.filter(([kind, , , , , , , , id]) =>
    kind === 'crate' ? supports.has(id) : !['chest', 'box', 'jewel', 'safe'].includes(kind),
  );
  const cabinets: CabinetCuts = new Map();
  const diagramFaces: number[] = [];
  // A cached or absent backing must never redirect a cut to another face.
  const plate = survey.fallenDeck;
  const edges = plate
    ? (survey.backingEdges ?? []).filter(
        ({ offset, source }) =>
          offset >= 0 && offset % 6 === 0 && source.length === 6 && source.every((v, i) => backing[offset + i] === v),
      )
    : [];
  const fill = edges.flatMap((edge) => edge.fill);
  // Loose fragments retain their surveyed elevation. Only the continuous
  // barracks plate adjusts the neighbouring backing and floor vertices.
  if (backing.length && survey.brokenFloor) fill.push(...survey.brokenFloor.deck);
  const draw = fill.length ? { ...survey, fallenDeck: [...(plate ?? []), ...fill] } : survey;
  const model = terrain(data, mask, draw, furniture, backing, containers, cabinets, diagramFaces);
  const floor = floorPositions(model, containers);
  const diagram = model.xyz.slice();
  for (let i = 0; i < model.floorCount; i += 3) if (Math.abs(required(floor[i + 1])) < 0.01) diagram[i + 2] = 0;
  // The 3D backing is recessed to avoid overlapping surfaces. In relief
  // its exposed edge must meet the level floor even at a shallow angle.
  // A measured slab may also sit at −65 mm. Elevation alone cannot identify the backing.
  const backingEnd = diagramFaces.length ? 3 * entry(diagramFaces, 0) : model.propVertex;
  for (let i = model.floorCount + 2; i < backingEnd; i += 3) if (diagram[i] === Math.fround(-0.065)) diagram[i] = 0;
  for (const { start, end, height } of cabinets.values())
    for (let i = start + 2; i < end; i += 3) diagram[i] = height(required(model.xyz[i]));
  if (model.wallStart < model.propStart)
    openShelves(diagram, entry(model.faces, model.wallStart) * 3, model.propVertex, model.frames);
  const extra = diagramFaces.length;
  if (!extra) return { ...model, diagram, cabinets, scene: model };

  // Keep the walls toggle and container hit ranges aligned with both renderers.
  const plateEnd = ((plate?.length ?? 0) / 9) * 4;
  const deckEnd = plateEnd + (fill.length / 9) * 4;
  if (plateEnd) {
    // The navigation bake climbs over chest lids. Fit the relief and its
    // backing to the real floor only inside the measured upper triangles.
    const first = entry(diagramFaces, 0) * 3;
    const deck = navigation({ xyz: model.xyz, faces: diagramFaces.slice(0, plateEnd), floorCount: model.xyz.length });
    let left = Infinity,
      right = -Infinity,
      near = Infinity,
      far = -Infinity;
    for (let i = first; i < first + (plate?.length ?? 0); i += 3) {
      const x = required(diagram[i]),
        z = required(diagram[i + 1]);
      left = Math.min(x, left);
      right = Math.max(x, right);
      near = Math.min(z, near);
      far = Math.max(z, far);
    }
    for (let i = 0; i < first; i += 3) {
      const x = required(diagram[i]),
        z = required(diagram[i + 1]),
        y = required(model.xyz[i + 2]);
      if (x < left || x > right || z < near || z > far) continue;
      const h = deck.ground(x, z, y);
      if (h !== null) diagram[i + 2] = h;
    }
    for (const { offset, corners } of edges) {
      const face = model.wallStart - ((backing.length - offset) / 6) * 4;
      for (const corner of corners) {
        const vertex = entry(model.faces, face + entry(corner, 0));
        for (let j = 0; j < 3; j++) diagram[vertex * 3 + j] = entry(corner, j + 1) / 1000;
      }
    }
  }
  const seams = (survey.grilleSeams?.length ?? 0) + (survey.reliefFloor?.length ?? 0);
  const floorEnd = deckEnd + (backing.length ? (seams / 6) * 4 : 0);
  const wallStart = model.wallStart + floorEnd;
  const propStart = model.propStart + extra;
  const faces = new Uint32Array(model.faces.length + extra);
  faces.set(model.faces.subarray(0, model.wallStart));
  if (floorEnd) faces.set(diagramFaces.slice(0, floorEnd), model.wallStart);
  if (plateEnd) {
    // The backing normally has a constant main-floor colour. Use the
    // same elevation ramp as the tilted panels wherever they meet.
    for (let i = model.wallStart - (backing.length / 6) * 4; i < model.wallStart; i += 4) {
      if (
        diagram[entry(faces, i) * 3 + 2] ||
        diagram[entry(faces, i + 1) * 3 + 2] ||
        diagram[entry(faces, i + 2) * 3 + 2]
      )
        faces[i + 3] = 0;
    }
  }
  faces.set(model.faces.subarray(model.wallStart, model.propStart), wallStart);
  faces.set(floorEnd ? diagramFaces.slice(floorEnd) : diagramFaces, model.propStart + floorEnd);
  faces.set(model.faces.subarray(model.propStart), propStart);
  const sections: Surface['sections'] = model.sections.map(([id, start, end]) => [id, start + extra, end + extra]);
  const altarEnd = (model.altarEnd ?? model.propStart) + extra;
  return { ...model, diagram, cabinets, scene: model, faces, wallStart, propStart, altarEnd, sections };
}

// Query the nearest floor vertex, not the highest surface. Route steps and
// notes at the same X/Z must keep the export order on stacked floors.
export function floorHeightLookup({ xyz, floorCount }: Pick<Surface, 'xyz' | 'floorCount'>) {
  const size = 4,
    stride = 4096;
  const cell = (x: number, z: number) => Math.floor(x / size) * stride + Math.floor(z / size);
  let remaining = 24;
  let grid: Map<number, number[]> | undefined;

  return (x: number, z: number) => {
    // A route alone needs only a handful of heights. Build once when a
    // collection of notes would otherwise keep rescanning the whole tier.
    if (!grid && --remaining === 0) {
      grid = new Map();
      for (let k = 0; k < floorCount; k += 3) {
        const id = cell(required(xyz[k]), required(xyz[k + 1]));
        const list = grid.get(id);
        if (list) list.push(k);
        else grid.set(id, [k]);
      }
    }
    let best = Infinity,
      index = -1;
    if (grid) {
      const center = cell(x, z);
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++) {
          const list = grid.get(center + i * stride + j);
          if (!list) continue;
          for (const k of list) {
            const d = (required(xyz[k]) - x) ** 2 + (required(xyz[k + 1]) - z) ** 2;
            if (d < best || (d === best && k < index)) {
              best = d;
              index = k;
            }
          }
        }
      // All points outside these nine cells are at least one cell away.
      if (best < size * size) return required(xyz[index + 2]);
    }

    // Sparse floors, shafts and positions beyond the map need an exact scan.
    let value = 0;
    best = Infinity;
    for (let k = 0; k < floorCount; k += 3) {
      const d = (required(xyz[k]) - x) ** 2 + (required(xyz[k + 1]) - z) ** 2;
      if (d < best) {
        best = d;
        value = required(xyz[k + 2]);
      }
    }
    return value;
  };
}

// Catalog arrays are immutable. Retain one drawing, including its backing
// identity so a successful retry replaces a floor built while offline.
// Every opening gets a fresh key for the scratch buffers and depth picker.
export function createSchematicCache() {
  let previous: unknown[];

  let geometry: (ReturnType<typeof schematic> & { nearest: ReturnType<typeof floorHeightLookup> }) | undefined;

  return (
    data: number[][],
    mask: number[],
    survey: Survey,
    props: Prop[],
    containers: Container[] | null | undefined,
    backing: number[],
  ) => {
    const sources = [data, mask, survey, props, containers, backing];
    if (!geometry || !previous || sources.some((source, i) => source !== previous[i])) {
      const mesh = schematic(data, mask, survey, props, containers ?? [], backing);
      geometry = { ...mesh, nearest: floorHeightLookup(mesh) };
      previous = sources;
    }

    return { ...geometry };
  };
}

function tint(r: number, g: number, b: number, f = 1) {
  return (255 << 24) | (Math.min(255, b * f) << 16) | (Math.min(255, g * f) << 8) | Math.min(255, r * f);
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

function shade(rgb: number, f: number) {
  return ((rgb & 255) * f) | 0 | ((((rgb >> 8) & 255) * f) << 8) | ((((rgb >> 16) & 255) * f) << 16) | 0xff000000;
}

// Scratch space follows the open tier. Closing the view releases its model.
// Each picker is valid until the next draw of this model.
type Frame = {
  core: ReturnType<typeof createCore>;
  screen: Float32Array;
  outside: Uint8Array;
  rampPtr?: number;
};

const buffers: WeakMap<Surface, Frame> = new WeakMap();

export function raster(
  ctx: CanvasRenderingContext2D,
  model: Surface,
  view: View,
  cut: number,
  walls: boolean,
  furniture = true,
) {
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
  const rampPtr = core.begin_frame(w, h, cut, scale, detailScale, stretch, tilt, rise, cos, sin, X, Y, ox, oy);
  if (!rampPtr) throw RangeError('Invalid relief frame');
  if (pool.rampPtr !== rampPtr) {
    new Uint32Array(core.memory.buffer, rampPtr, ramp.length).set(ramp);
    pool.rampPtr = rampPtr;
  }

  const limit = furniture ? xyz.length : (model.propVertex ?? xyz.length);
  for (let i = 0, vertex = 0; i < limit; i += 3, vertex++) {
    const x = xyz[i],
      z = xyz[i + 1],
      elevation = xyz[i + 2];
    if (x === undefined || z === undefined || elevation === undefined) throw RangeError('Incomplete vertex');
    const u = x - ox,
      v = z - oy,
      height = elevation * stretch;
    const t = u * sin + v * cos;
    const sx = Math.fround(X + scale * (u * cos - v * sin));
    const sy = Math.fround(Y + scale * (t * tilt - height * rise));
    screen[i] = sx;
    screen[i + 1] = sy;
    screen[i + 2] = t * rise + height * tilt;
    // Test the same rounded coordinates that the rasterizer receives.
    outside[vertex] =
      Number(sx < 0) |
      (Number(sx >= w) << 1) |
      (Number(sy < 0) << 2) |
      (Number(sy >= h) << 3) |
      (Number(elevation > cut) << 4);
  }

  const end = furniture ? faces.length : propStart;
  for (let i = 0; i < end; i += 4) {
    if (!walls && i >= wallStart && i < propStart) {
      i = propStart - 4;
      continue;
    }

    const ia = faces[i],
      ib = faces[i + 1],
      ic = faces[i + 2],
      kind = faces[i + 3];
    if (ia === undefined || ib === undefined || ic === undefined || kind === undefined)
      throw RangeError('Incomplete face');
    const ca = outside[ia],
      cb = outside[ib],
      cc = outside[ic];
    if (ca === undefined || cb === undefined || cc === undefined) throw RangeError('Invalid face index');
    if (ca & cb & cc) continue;
    const a = 3 * ia,
      b = 3 * ib,
      c = 3 * ic;
    const ha = required(xyz[a + 2]),
      hb = required(xyz[b + 2]),
      hc = required(xyz[c + 2]);
    const ax = required(screen[a]),
      ay = required(screen[a + 1]),
      bx = required(screen[b]),
      by = required(screen[b + 1]),
      cx = required(screen[c]),
      cy = required(screen[c + 1]);
    const left = Math.max(0, Math.ceil(Math.min(ax, bx, cx))),
      right = Math.min(w - 1, Math.floor(Math.max(ax, bx, cx)));
    const top = Math.max(0, Math.ceil(Math.min(ay, by, cy))),
      bottom = Math.min(h - 1, Math.floor(Math.max(ay, by, cy)));
    if (left > right || top > bottom) continue;
    const za = required(screen[a + 2]),
      zb = required(screen[b + 2]) - za,
      zc = required(screen[c + 2]) - za;
    const side = kind === 2 || (kind >= 6 && kind % 2 === 0);
    // On a diagram wall, both triangles use a horizontal edge for lighting.
    // The diagonal of the second triangle otherwise leaves a dark wedge.
    const diagonal = model.diagram && side && ha !== hb && hb === hc;
    const dx = diagonal ? cx - bx : bx - ax,
      dy = diagonal ? cy - by : by - ay;
    const light = side ? 0.68 + 0.32 * Math.abs(dx / (Math.hypot(dx, dy) || 1)) : 1;
    const material = model.diagram && kind === 4 ? required(ramp[2000]) : required(materials[kind]);
    const solid = side ? shade(material, light) : material;
    const rendered = core.triangle(
      left,
      right,
      top,
      bottom,
      ax,
      ay,
      bx,
      by,
      cx,
      cy,
      za,
      zb,
      zc,
      ha,
      hb,
      hc,
      kind,
      solid,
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

  const pick = (x: number, y: number): [number, number, number] | null => {
    if (x < 0 || y < 0 || x >= w || y >= h) return null;
    x = Math.floor(x);
    y = Math.floor(y);
    const z = depth[y * w + x];
    if (z === undefined || !Number.isFinite(z)) return null;
    const u = (x - X) / scale,
      v = (y - Y) / scale,
      t = v * tilt + z * rise;

    return [ox + u * cos + t * sin, oy - u * sin + t * cos, (z * tilt - v * rise) / stretch];
  };

  // Re-test only container triangles on a tap. Matching the displayed depth
  // keeps an occluded section from stealing a wall or upper-floor tap.

  pick.container = (x: number, y: number) => {
    if (!furniture || !model.sections || x < 0 || y < 0 || x >= w || y >= h) return null;
    x = Math.floor(x);
    y = Math.floor(y);
    const z = depth[y * w + x];
    if (z === undefined || !Number.isFinite(z)) return null;
    for (const [id, first, last] of model.sections) {
      for (let i = first; i < last; i += 4) {
        const a = required(faces[i]) * 3,
          b = required(faces[i + 1]) * 3,
          c = required(faces[i + 2]) * 3;
        const ax = required(screen[a]),
          ay = required(screen[a + 1]),
          bx = required(screen[b]),
          by = required(screen[b + 1]),
          cx = required(screen[c]),
          cy = required(screen[c + 1]);
        if (
          x < Math.min(ax, bx, cx) ||
          x > Math.max(ax, bx, cx) ||
          y < Math.min(ay, by, cy) ||
          y > Math.max(ay, by, cy)
        )
          continue;
        // Only the handful of faces under the pointer cross the WASM boundary.
        // The renderer tests their height against exactly the same cut as the draw.
        if (
          core.hit_triangle(
            x,
            y,
            ax,
            ay,
            required(xyz[a + 2]),
            required(screen[a + 2]),
            bx,
            by,
            required(xyz[b + 2]),
            required(screen[b + 2]),
            cx,
            cy,
            required(xyz[c + 2]),
            required(screen[c + 2]),
          )
        )
          return id;
      }
    }

    return null;
  };

  return pick;
}
