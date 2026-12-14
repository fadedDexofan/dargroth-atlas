// The first 16 groups come from the scene catalog. Dynamic IDs use distinct
// prefixes because Unity instance IDs are not scene transform IDs.
export const layerGroups = [
  ['Initially lit', '#ffe391', '☀'],
  ['Lights to activate', '#eea66d', '✧'],
  ['Other light sources', '#c2bddf', '◌'],
  ['Live · Ground items', '#67ebc9', '✦'],
  ['Live · Container loot', '#69d7ff', '▣'],
  ['Interaction points', '#85dbd3', '✥'],
  ['Creature locations', '#ff9078', '▲'],
  ['Creature call zones', '#f3b07a', '◎'],
  ['Live · Living creatures', '#ff6279', '◆'],
];

export const groundItems = 19;

export const containerLoot = 20;

// Keep the tab order, search filter and visual order identical.
export const liveCreatures = 24;

export const layerOrder = [
  liveCreatures,
  groundItems,
  containerLoot,
  21,
  4,
  5,
  6,
  12,
  22,
  23,
  9,
  8,
  16,
  17,
  18,
  0,
  1,
  2,
  3,
  7,
  10,
  11,
  13,
  14,
  15,
];

/**
 * @typedef {(label: string) => string} Translate
 * @typedef {ReadonlyMap<string|null, { name: string, search?: string }>} Catalog
 * @typedef {{
 *   flag?: string, hint: string, search?: string, keys?: (string|null)[] | null,
 *   containerId?: number | string, choices?: number
 * }} Metadata
 * @typedef {[
 *   group: number, x: number, z: number, y: number, title: string, chance: number,
 *   active: number, source: string, name: string, id: number | string, details?: Metadata
 * ]} Row
 * @typedef {'use' | 'rest' | 'statues' | 'pedestals' | 'switch' | 'obelisk' |
 *   'artifact' | 'portal' | 'core' | 'statue' | 'unknown'} Activation
 * @typedef {[
 *   x: number, z: number, y: number, transform: number, name: string,
 *   state: 'lit' | 'off' | 'unknown', activation: Activation, control: number[] | null
 * ]} Light
 * @typedef {import('./live-loot.js').Snapshot} Snapshot
 * @typedef {import('./live-loot.js').Entity} Entity
 */
/** @param {number | undefined} group */
export function isLiveGroup(group) {
  return group === groundItems || group === containerLoot || group === liveCreatures;
}

/**
 * @param {ReadonlySet<number>} enabled
 * @param {boolean} veil
 */
export function liveMask(enabled, veil) {
  if (veil) return 0;

  return (
    Number(enabled.has(groundItems)) +
    2 * Number(enabled.has(containerLoot)) +
    4 * Number(enabled.has(liveCreatures))
  );
}

/**
 * @param {Light} light
 * @param {Translate} tr
 * @returns {Row}
 */
export function lightPoint([x, z, y, transform, name, state, activation, control], tr) {
  const group = state === 'lit' ? 16 : activation === 'unknown' ? 18 : 17;
  const flag = tr(
    { lit: 'Lit at start', off: 'Unlit at start', unknown: 'Initial state unknown' }[state],
  );
  const action = {
    unknown: '',
    use: 'Light it here.',
    rest: 'Use the resting place.',
    statues: 'Activate all four library statues.',
    pedestals: 'Activate the linked hero pedestals.',
    switch: 'Use the linked switch.',
    obelisk: 'Activate the Sool obelisk.',
    artifact: 'Place the artifact on the pedestal.',
    portal: 'Activate Teralixor’s portal.',
    core: 'Activate every energy core segment.',
    statue: 'Activate the linked library statue.',
  }[activation];
  const details = action && !(state === 'lit' && activation === 'use') ? [tr(action)] : [];
  if (control) {
    const [u, v, h, id] = control;
    details.push('X ' + u + ' · Z ' + v + ' · Y ' + h + ' · #' + id);
  }

  return [
    group,
    x,
    z,
    y,
    tr(name),
    0,
    1,
    tr('Light source'),
    name,
    'light-' + transform,
    { flag, hint: details.join(' ') },
  ];
}

/**
 * @param {string|null} key
 * @param {Catalog} catalog
 */
function itemLabel(key, catalog) {
  return catalog.get(key)?.name ?? key?.replaceAll('_', ' ') ?? '';
}

/**
 * @param {(string|null)[]} keys
 * @param {Catalog} catalog
 */
export function inventoryRows(keys, catalog) {
  /** @type {Map<string|null, number>} */
  const counts = new Map();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);

  return [...counts].map(([key, count]) => ({ key, count, name: itemLabel(key, catalog) }));
}

/**
 * @param {(string|null)[] | null} keys
 * @param {Catalog} catalog
 * @param {Translate} tr
 */
export function inventory(keys, catalog, tr) {
  if (keys === null) return tr('Contents unknown');
  if (!keys.length) return tr('Empty');

  return inventoryRows(keys, catalog)
    .map(({ name, count }) => name + (count > 1 ? ' ×' + count : ''))
    .join(' · ');
}

// Index the immutable scene once per tier. Match in integer centimetres so
// the two-centimetre tolerance holds at positive and negative coordinates.
const containerIndexes = new WeakMap();
/** @param {number} value */
const cm = (value) => Math.round(value * 100);

/**
 * @param {Row[]} scene
 * @returns {Map<number, Row[]>}
 */
function containerIndex(scene) {
  if (containerIndexes.has(scene)) return containerIndexes.get(scene);
  const index = new Map();
  for (const row of scene) {
    if (row[0] !== 7) continue;
    const x = cm(row[1]);
    if (!index.has(x)) index.set(x, []);
    index.get(x).push(row);
  }

  containerIndexes.set(scene, index);

  return index;
}

/**
 * @param {number} x
 * @param {number} z
 * @param {number} y
 * @param {Map<number, Row[]>} candidates
 */
function findContainer(x, z, y, candidates) {
  let match;
  for (let delta = -2; delta <= 2; delta++) {
    for (const row of candidates.get(cm(x) + delta) ?? []) {
      if (Math.abs(cm(row[2]) - cm(z)) > 2 || Math.abs(cm(row[3]) - cm(y)) > 2) continue;
      // Ambiguous cabinet sections must remain separate pins.
      if (match) return;
      match = row;
    }
  }

  return match;
}

/**
 * @param {Pick<Snapshot, 'items' | 'containers' | 'creatures'>} frame
 * @param {number[]} origin
 * @param {Row[]} scene
 * @param {Catalog} catalog
 * @param {Translate} tr
 * @param {number} mask
 */
export function lootPoints(frame, origin, scene, catalog, tr, mask) {
  const [ox, oz] = origin;
  /** @type {Row[]} */
  const result = [];
  /** @param {number} value */
  const metres = (value) => cm(value) / 100;
  /**
   * @param {number} x
   * @param {number} y
   * @param {number} z
   * @returns {[number, number, number]}
   */
  const position = (x, y, z) => [metres(x - ox), metres(oz - z), metres(y)];
  /** @param {string} key */
  const search = (key) => catalog.get(key)?.search ?? key;
  if (mask & 4) {
    /** @type {Map<string, string>} */
    const names = new Map();
    for (const row of scene) if (row[0] === 22) names.set(row[7], row[4]);
    for (const [id, x, y, z, controller] of frame.creatures ?? []) {
      result.push([
        liveCreatures,
        ...position(x, y, z),
        names.get(controller) ?? tr('Creature'),
        0,
        1,
        tr('Creature'),
        controller,
        'creature-' + id,
        {
          flag: tr('Live · Alive'),
          hint: tr('Last observed position. The creature can move between updates.'),
        },
      ]);
    }
  }

  if (mask & 1)
    for (const [id, x, y, z, key] of frame.items) {
      const title = itemLabel(key, catalog);
      result.push([
        groundItems,
        ...position(x, y, z),
        title,
        0,
        1,
        tr('Ground item'),
        key,
        'item-' + id,
        { flag: tr('Live · On the ground'), hint: '', search: search(key) },
      ]);
    }

  if (mask & 2) {
    const candidates = containerIndex(scene);
    for (const [id, x, y, z, open, keys] of frame.containers) {
      const [u, v, h] = position(x, y, z);
      const match = findContainer(u, v, h, candidates);
      const flag = tr(open === null ? 'Live · State unknown' : open ? 'Live · Open' : 'Live · Closed');
      const title = match?.[4] ?? tr('Container');
      result.push([
        containerLoot,
        u,
        v,
        h,
        title,
        0,
        1,
        tr('Container'),
        match?.[8] ?? title,
        'container-' + id,
        {
          flag,
          keys,
          hint: inventory(keys, catalog, tr),
          search: keys?.map(search).join(' '),
          containerId: match?.[9],
        },
      ]);
    }
  }

  return result;
}

// A new snapshot rebuilds all Live rows, even when only one item moved.
// Rebind every grouped hit so cycling cannot reveal a previous hero's loot.
/**
 * @param {Row[]} rows
 * @param {number} index
 * @param {Row[]} current
 */
export function refreshStack(rows, index, current) {
  const latest = new Map(current.filter((row) => isLiveGroup(row[0])).map((row) => [row[9], row]));
  const updated = rows.map((row) => (isLiveGroup(row[0]) ? latest.get(row[9]) : row));
  const selected = updated[index];
  if (!selected) return null;
  const kept = updated.filter((row) => row !== undefined);

  return { rows: kept, index: kept.indexOf(selected) };
}
