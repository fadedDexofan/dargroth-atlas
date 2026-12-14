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
};

/**
 * @typedef {import('./map-layers.js').Row} Row
 * @typedef {string | number} Id
 * @typedef {[number, number, number]} Vec
 * @typedef {[number, number]} Pixel
 * @typedef {(x: number, z: number, y: number) => Pixel | null} Projection
 * @typedef {{row: Row, label: string, kind: keyof typeof labels}} Link
 * @typedef {{
 *   links: [Id, keyof typeof labels, Id][], anchors: Record<Id, Vec>, boxes: Record<Id, Vec[][]>
 * }} Interactions
 */
/** @type {Record<string, string>} */
const hints = {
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
  ReservoirTapAction: 'Check the reservoir for a missing tap handle.',
};

/**
 * @param {Interactions} data
 * @param {Row[]} rows
 */
export function indexInteractions(data, rows) {
  // Some transforms have both a generic door and its quest action.
  /** @type {Map<Id, Row>} */
  const byId = new Map();
  for (const row of rows) {
    if (!byId.has(row[9]) || row[0] === 10) byId.set(row[9], row);
  }

  /** @type {Map<Id, Link[]>} */
  const links = new Map();

  /**
   * @param {Id} key
   * @param {Id} target
   * @param {keyof typeof labels} kind
   * @param {boolean} reverse
   */
  function connect(key, target, kind, reverse) {
    const row = byId.get(target);
    if (!row) throw Error('Missing interaction target ' + target);
    const list = links.get(key) ?? [];
    if (list.some((p) => p.row === row && p.kind === kind)) return;
    list.push({ row, kind, label: labels[kind][Number(reverse)] });
    links.set(key, list);
  }

  for (const [a, kind, b] of data.links) connect(a, b, kind, false);
  for (const [a, kind, b] of data.links) connect(b, a, kind, true);

  return { links, anchors: data.anchors, boxes: data.boxes };
}

/**
 * @param {Row} row
 * @param {Link[]} links
 * @param {Id[]} [mountedRopes]
 */
export function interactionHint(row, links, mountedRopes = []) {
  if (
    row[7] === 'RopeTransition' &&
    (mountedRopes.includes(row[9]) ||
      links.some((p) => p.kind === 'leads' && mountedRopes.includes(p.row[9])))
  )
    return 'In a new run, the rope is already attached here.';

  if (row[0] === 22)
    return 'Scene placement. The creature may move, appear later or be absent in your run.';
  if (row[7] === 'GrillTransition' && links.some((p) => p.label === 'Leads to'))
    return 'Check the crossing odds. Creatures can appear on the first trip. Once explored, this grate takes you straight to the exit.';

  return hints[row[7]] || '';
}

// Use the original transform for navigation. CheckPoint is a visibility
// target on the object, and may be above the floor or recessed in a wall.
/**
 * @template {{id:Id, anchor?: Position, boxes?: Vec[][]}} T
 * @param {T} point
 * @param {ReturnType<typeof indexInteractions>} index
 */
export function attachGeometry(point, index) {
  const check = index.anchors[point.id];
  if (check) point.anchor = { x: check[0], z: check[1], y: check[2] };
  point.boxes = index.boxes[point.id];

  return point;
}

/**
 * @param {Element} parent
 * @param {Row | undefined} origin
 * @param {Link[]} links
 * @param {(label:string) => string} tr
 * @param {string[]} compass
 * @param {(row:Row) => void} visit
 */
export function linkButtons(parent, origin, links, tr, compass, visit) {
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

/** @type {Record<string, number[]>} */
export const layerSets = {
  Interact: [1, 2, 3, 5, 6, 11, 12, 13, 14, 21],
  Secrets: [4],
  Enemies: [9, 22, 23],
  Traps: [8],
  Loot: [7, 15],
};

// Undefined preserves partial selections in the other categories.
/**
 * @param {ReadonlySet<number>} enabled
 * @param {boolean} [interactions]
 * @param {boolean} [secrets]
 * @param {boolean} [enemies]
 * @param {boolean} [traps]
 * @param {boolean} [loot]
 */
export function sceneLayers(enabled, interactions, secrets, enemies, traps, loot) {
  const layers = new Set(enabled);
  const state = {
    Interact: interactions,
    Secrets: secrets,
    Enemies: enemies,
    Traps: traps,
    Loot: loot,
  };
  for (const [name, show] of Object.entries(state)) {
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
/**
 * @param {Vec[]} corners
 * @param {Projection} project
 */
export function silhouette(corners, project) {
  const v = [];
  for (const point of corners) {
    const q = project(...point);
    if (!q) return null;
    v.push(q);
  }

  v.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  /** @param {Pixel[]} points */
  function half(points) {
    /** @type {Pixel[]} */
    const result = [];
    for (const c of points) {
      while (result.length >= 2) {
        const a = result[result.length - 2],
          b = result[result.length - 1];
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

/**
 * @param {CanvasRenderingContext2D} g
 * @param {{boxes:Vec[][], group:number, color:string}} point
 * @param {Projection} project
 * @param {boolean} selected
 */
export function outline(g, point, project, selected) {
  const path = new Path2D();
  let any = false;
  for (const corners of point.boxes) {
    const hull = silhouette(corners, project);
    if (!hull) continue;
    path.moveTo(...hull[0]);
    for (let i = 1; i < hull.length; i++) path.lineTo(...hull[i]);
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
/**
 * @typedef {{x: number, y: number, z: number}} Position
 * @typedef {Position & {group?: number, id?: Id}} Marker
 */
/**
 * @template {Marker} T
 * @typedef {{point: T, order: number, distance: number, priority: number}} Candidate
 * @typedef {(
 *   eye: Position, radius: number, cut: number, wide: boolean, goal?: Marker | null,
 *   destination?: Pick<Marker, 'group' | 'id'> | null, live?: T | null, waypoint?: T | null
 * ) => T[]} Query
 */
/**
 * @template {Marker} T
 * @param {T[]} points
 * @param {T[]} [overview]
 * @returns {Query<T>}
 */
export function markerQuery(points, overview = points) {
  const size = 24;
  /** @type {Map<number, Map<number, Candidate<T>[]>>} */
  const columns = new Map();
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
    overview === points
      ? all
      : overview.map((point, order) => ({ point, order, priority: 0, distance: 0 }));

  return (p, radius, cut, wide, goal, destination, live, waypoint) => {
    /** @type {Candidate<T>[]} */
    const candidates = [];

    /** @param {Candidate<T>} entry */
    function add(entry) {
      const point = entry.point;
      if (point.y > cut) return;
      const dx = point.x - p.x,
        dy = point.y - p.y,
        dz = point.z - p.z;
      if (!wide && (Math.abs(dx) >= radius || Math.abs(dz) >= radius)) return;
      // Use the same distance for exact boundary checks and stable sorting.
      const distance = Math.hypot(dx, dy, dz);
      if (!wide && distance >= radius) return;
      const focused =
        point.group != null && point.group === destination?.group && point.id === destination.id;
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
