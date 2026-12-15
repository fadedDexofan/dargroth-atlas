import { entry } from './entry.js';
import type { Row } from './map-layers.js';
import { describeLink } from './comparison.js';

// Relations are directed. A link back from an item describes its use,
// not a second requirement. A passage may also have a distinct return route.
const labels = {
  opens: ['Opens', 'Opened by'],
  unlocks: ['Unlocks', 'Unlocked by'],
  moves: ['Moves', 'Controlled by'],
  activates: ['Activates', 'Activated by'],
  requires: ['Requires', 'Used at'],
  disarms: ['Disables', 'Disabled by'],
  triggers: ['Triggers', 'Triggered by'],
  paired: ['Opens together', 'Opens together'],
  calls: ['Can call', 'Called from'],
  hatch: ['Hatch', 'Ladder'],
  leads: ['Leads to', 'Arrival from'],
  shelter: ['Close for safe rest', 'Protects rest site'],
} as const;

type Id = string | number;
export type Vec = [number, number, number];
type Pixel = [number, number];
export type Projection = (x: number, z: number, y: number) => Pixel | null;
type Link = { row: Row; label: string; kind: keyof typeof labels };
export type Interactions = {
  links: [Id, keyof typeof labels, Id][];
  unsafeRest: number[];
  anchors: Record<Id, Vec>;
  arrivals: Record<Id, Vec>;
  boxes: Record<Id, Vec[][]>;
};

// A pouch is a container in the scene. Its name says nothing about its contents.
export function pouchPoints(value: unknown, scene: Row[], label: { name: string; search: string }): Row[] {
  if (!Array.isArray(value)) throw Error('Invalid pouch list');
  if (!value.length) return [];
  const occupied = new Set(scene.map((row) => row[9]));
  return value.map((raw: unknown) => {
    if (!Array.isArray(raw) || raw.length !== 4) throw Error('Invalid pouch transform');
    const fields: readonly unknown[] = raw;
    const [id, x, z, y] = fields;
    if (typeof id !== 'number' || typeof x !== 'number' || typeof z !== 'number' || typeof y !== 'number')
      throw Error('Invalid pouch coordinates');
    if (!Number.isSafeInteger(id) || id <= 0 || occupied.has(id) || ![x, z, y].every(Number.isFinite))
      throw Error('Invalid or duplicate pouch transform');
    occupied.add(id);
    return [
      7,
      x,
      z,
      y,
      label.name,
      1,
      1,
      'Container',
      'BagOfCoins',
      id,
      { item: 'BagOfCoins', hint: '', search: label.search },
    ];
  });
}

const hints: Record<string, string> = {
  OpenHiddenDoor:
    'Face the wall at close range. Stop running, aiming and blocking. Wait until danger passes. A lit lamp makes the seam easier to spot.',
  RopeTransition: 'Check the anchor at the descent. If there’s no rope, bring one.',
  GrillTransition:
    'The exit can change between runs. Check the crossing odds and watch for creatures on your first trip.',
  StonePressurePlate: 'Stepping on the plate can trigger traps. Look for a switch before crossing.',
  CreatureSpawnPoint: 'Possible spawn point. A creature may appear here during a run.',
  CreatureCallTrigger:
    'Entering this area can draw nearby creatures here. The linked markers show their starting positions.',
  BatteryBoxAction: 'Insert a charged battery into the socket.',
  ReservoirTapAction: 'Bring an empty flask. If the tap handle is missing, search nearby containers.',
};

export function indexInteractions(data: Interactions, rows: Row[]) {
  // Some transforms have both a generic door and its quest action.
  const byId: Map<Id, Row> = new Map();
  const { arrivals } = data;
  if (!arrivals || typeof arrivals !== 'object' || Array.isArray(arrivals)) throw Error('Invalid landing table');
  let landings = 0;
  for (const row of rows) {
    const kind = row[7];
    if (row[6] && (kind === 'RopeTransition' || kind === 'LadderTransition' || kind === 'GrillTransition')) {
      const point = arrivals[row[9]];
      if (!Array.isArray(point) || point.length !== 3 || !point.every(Number.isFinite))
        throw Error('Invalid landing for ' + row[9]);
      landings++;
    }
    if (!byId.has(row[9]) || row[0] === 10) byId.set(row[9], row);
  }

  if (landings !== Object.keys(arrivals).length) throw Error('Unmatched passage landing');
  const links: Map<Id, Link[]> = new Map();

  function connect(key: Id, target: Id, kind: keyof typeof labels, reverse: boolean) {
    const row = byId.get(target);
    if (!row) throw Error('Missing interaction target ' + target);
    const list = links.get(key) ?? [];
    if (list.some((p) => p.row === row && p.kind === kind)) return;
    list.push({ row, kind, label: labels[kind][reverse ? 1 : 0] });
    links.set(key, list);
  }

  for (const [a, kind, b] of data.links) connect(a, b, kind, false);
  for (const [a, kind, b] of data.links) connect(b, a, kind, true);

  return {
    links,
    unsafeRest: new Set<Id>(data.unsafeRest),
    anchors: data.anchors,
    boxes: data.boxes,
    arrivals,
  };
}

// A missing door reference is not evidence of an unsafe site.
export function restMode(row: Row, links: readonly Link[], unsafeRest?: ReadonlySet<Id>) {
  if (row[7] !== 'SleepingPlace' || !row[6]) return;
  if (unsafeRest?.has(row[9])) return 'unsafe';
  if (links.some((link) => link.kind === 'shelter')) return 'doors';
}

export function interactionHint(row: Row, links: Link[], mountedRopes: Id[] = [], unsafeRest?: ReadonlySet<Id>) {
  const rest = restMode(row, links, unsafeRest);
  if (rest === 'doors') return 'Close all linked doors before resting.';
  if (rest === 'unsafe') return 'Resting here always carries a risk.';

  if (
    row[7] === 'RopeTransition' &&
    (mountedRopes.includes(row[9]) || links.some((p) => p.kind === 'leads' && mountedRopes.includes(p.row[9])))
  )
    return 'In a new run, the rope is already attached here.';

  if (row[0] === 22)
    return row[6]
      ? 'The creature may move, appear later or be absent in your run.'
      : 'It’s unknown whether the creature appears here during a run.';
  if (row[7] === 'GrillTransition' && links.some((p) => p.label === 'Leads to'))
    return 'Check the crossing odds. Creatures can appear on the first trip. Once explored, this grate takes you straight to the exit.';

  return hints[row[7]] || '';
}

// Wall-mounted transitions may have a pivot well above the room. Walk
// starts at the local landing. Fly, Orbit and the pin keep the original pivot.
export function walkTarget(p: Position, row: Row | undefined, index: ReturnType<typeof indexInteractions>): Position {
  const feet = row && index.arrivals[row[9]];
  return feet ? { x: feet[0], z: feet[1], y: feet[2] } : p;
}

// CheckPoint marks a visible part of an object, sometimes above the floor or inset in a wall.
export function attachGeometry<T extends { id: Id; anchor?: Position; boxes?: Vec[][] }>(
  point: T,
  index: ReturnType<typeof indexInteractions>,
) {
  const check = index.anchors[point.id];
  if (check) point.anchor = { x: check[0], z: check[1], y: check[2] };
  const boxes = index.boxes[point.id];
  if (boxes) point.boxes = boxes;
  else delete point.boxes;

  return point;
}

export function linkButtons(
  parent: Element,
  origin: Row | undefined,
  links: Link[],
  tr: (label: string) => string,
  compass: string[],
  visit: (row: Row) => void,
) {
  parent.replaceChildren();
  if (!origin) return;
  for (const { row, label } of links) {
    const button = document.createElement('button');
    const distance = describeLink(origin, row, tr, compass);
    button.type = 'button';
    button.textContent = tr(label) + ' · ' + row[4] + ' · ' + distance;
    button.title = tr('Straight-line distance and height difference');
    button.onclick = () => visit(row);
    parent.append(button);
  }
}

export const layerNames = ['Interact', 'Secrets', 'Enemies', 'Traps', 'Loot'] as const;
export type LayerName = (typeof layerNames)[number];
export const layerSets: Record<LayerName, number[]> = {
  Interact: [1, 2, 3, 5, 6, 11, 12, 13, 14, 21],
  Secrets: [4],
  Enemies: [9, 22, 23],
  Traps: [8],
  Loot: [7, 15],
};

// Undefined preserves partial selections in the other categories.
export function sceneLayers(
  enabled: ReadonlySet<number>,
  interactions?: boolean,
  secrets?: boolean,
  enemies?: boolean,
  traps?: boolean,
  loot?: boolean,
) {
  const layers = new Set(enabled);
  const state = {
    Interact: interactions,
    Secrets: secrets,
    Enemies: enemies,
    Traps: traps,
    Loot: loot,
  };
  for (const name of layerNames) {
    const show = state[name];
    if (show === undefined) continue;
    for (const id of layerSets[name]) {
      if (show) layers.add(id);
      else layers.delete(id);
    }
  }

  return layers;
}

// The silhouette of a convex box is the convex hull of its projected corners.
// Never join partial projections across the camera plane.
export function silhouette(corners: Vec[], project: Projection) {
  const v = [];
  for (const point of corners) {
    const q = project(...point);
    if (!q) return null;
    v.push(q);
  }

  v.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  function half(points: Pixel[]) {
    const result: Pixel[] = [];
    for (const c of points) {
      while (result.length >= 2) {
        const a = entry(result, result.length - 2),
          b = entry(result, result.length - 1);
        if ((b[0] - a[0]) * (c[1] - a[1]) > (b[1] - a[1]) * (c[0] - a[0])) break;
        result.pop();
      }

      result.push(c);
    }

    result.pop();

    return result;
  }

  const border = half(v).concat(half(v.reverse()));

  return border.length >= 3 ? border : null;
}

export function outline(
  g: CanvasRenderingContext2D,
  point: { boxes: Vec[][]; group: number; color: string },
  project: Projection,
  selected: boolean,
) {
  const path = new Path2D();
  let any = false;
  for (const corners of point.boxes) {
    const hull = silhouette(corners, project);
    if (!hull) continue;
    for (const [i, pixel] of hull.entries()) {
      if (i === 0) path.moveTo(...pixel);
      else path.lineTo(...pixel);
    }
    path.closePath();
    any = true;
  }

  if (!any) return null;
  g.save();
  g.lineJoin = 'round';
  g.fillStyle = point.color;
  g.globalAlpha = selected ? 0.24 : 0.1;
  g.fill(path);
  g.globalAlpha = selected ? 1 : 0.83;
  g.strokeStyle = point.color;
  g.lineWidth = selected ? 2.5 : 1.5;
  if (point.group === 23) g.setLineDash([6, 4]);
  g.stroke(path);
  g.restore();

  return path;
}

// Build once per layer change or loot snapshot. Preserve insertion order when two
// markers share a transform, even when they land in different spatial cells.
export type Position = { x: number; y: number; z: number };
export type Marker = Position & { group?: number; id?: Id };

type Candidate<T extends Marker> = { point: T; order: number; distance: number; priority: number };
export type Query<T extends Marker> = (
  eye: Position,
  radius: number,
  cut: number,
  wide: boolean,
  goal?: Marker | null,
  destination?: Pick<Marker, 'group' | 'id'> | null,
  live?: T | null,
  waypoint?: T | null,
  accept?: (point: T) => boolean,
) => T[];

export function markerQuery<T extends Marker>(points: T[], overview: T[] = points): Query<T> {
  const size = 24;

  const columns: Map<number, Map<number, Candidate<T>[]>> = new Map();
  const all = [];
  for (const [order, point] of points.entries()) {
    const x = Math.floor(point.x / size);
    const z = Math.floor(point.z / size);
    let column = columns.get(x);
    if (!column) {
      column = new Map();
      columns.set(x, column);
    }

    let cell = column.get(z);
    if (!cell) {
      cell = [];
      column.set(z, cell);
    }

    const entry = { point, order, distance: 0, priority: 0 };
    cell.push(entry);
    if (overview === points) all.push(entry);
  }

  const distant =
    overview === points ? all : overview.map((point, order) => ({ point, order, priority: 0, distance: 0 }));

  return (p, radius, cut, wide, goal, destination, live, waypoint, accept) => {
    const candidates: Candidate<T>[] = [];

    function add(entry: Candidate<T>) {
      const point = entry.point;
      if (point.y > cut) return;
      const dx = point.x - p.x,
        dy = point.y - p.y,
        dz = point.z - p.z;
      if (!wide && (Math.abs(dx) >= radius || Math.abs(dz) >= radius)) return;
      // Use the same distance for exact boundary checks and stable sorting.
      const distance = Math.hypot(dx, dy, dz);
      if (!wide && distance >= radius) return;
      // Offscreen markers cannot affect priority, distance or the original tie order.
      if (accept && !accept(point)) return;
      const focused = point.group != null && point.group === destination?.group && point.id === destination.id;
      const priority = Number(focused) * 2 + Number(point === goal);
      entry.priority = priority;
      entry.distance = distance;
      candidates.push(entry);
    }

    if (waypoint && !wide) add({ point: waypoint, order: -2, distance: 0, priority: 0 });
    if (live) add({ point: live, order: -1, distance: 0, priority: 0 });
    if (wide) distant.forEach(add);
    else {
      const right = Math.floor((p.x + radius) / size);
      const bottom = Math.floor((p.z + radius) / size);
      for (let x = Math.floor((p.x - radius) / size); x <= right; x++) {
        const column = columns.get(x);
        if (!column) continue;
        for (let z = Math.floor((p.z - radius) / size); z <= bottom; z++) {
          const cell = column.get(z);
          if (cell) for (const entry of cell) add(entry);
        }
      }
    }

    candidates.sort((a, b) => b.priority - a.priority || a.distance - b.distance || a.order - b.order);

    return candidates.map((c) => c.point);
  };
}

// The far plane reaches 120 m. Keep the exact projected pixels for this frame
// so that offscreen candidates need neither sorting nor a second projection.
export function projectedMarkers<T extends Marker>(project: (point: T) => Pixel | null) {
  const pixels: Map<T, Pixel> = new Map();

  return {
    pixels,

    accept(this: void, point: T) {
      const q = project(point);
      if (!q) return false;
      pixels.set(point, q);

      return true;
    },
  };
}
