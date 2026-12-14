import { local, webLive } from './bridge.js';
import { installTerms } from './terms.js';
import { installArt } from './art.js';
import { indexInteractions, interactionHint } from './interactions.js';
import { itemSearch } from './item-search.js';
import {
  layerGroups,
  lightPoint,
  lootPoints,
  isLiveGroup,
  inventory,
  inventoryRows,
  containerLoot,
} from './map-layers.js';
import { gameTerms, markerSymbols, translate, locale } from './language.js';

/**
 * @typedef {import('./map-layers.js').Row} Row
 * @typedef {import('./map-layers.js').Metadata} Metadata
 * @typedef {[number, number, string, string, string, number | null, string]} Step
 * @typedef {{id:string, name:string, description?:string}} Entry
 * @typedef {{id:string, name:string, search?:string, text?:string, key?:string}} Item
 * @typedef {Entry & {level:number, perk:boolean, goal?:number, value?:number}} Skill
 * @typedef {Entry & {value:number, base:number, max?:number}} Spec
 * @typedef {Entry & {description:string, negative:boolean, book:boolean, state:string,
 *   queue:number, value:number|null, goal:number|null}} Trait
 * @typedef {{id:string, read:boolean|null, held:boolean|null, success:string, failure:string}} Book
 * @typedef {{skills:Skill[], specs:Spec[]}} Preset
 * @typedef {{traits:Trait[], books:Book[], limit:number, used:number, queued:number}} Guide
 * @typedef {Guide & Preset & {class:string, stats?:Record<string,boolean|number>|null}} Progress
 * @typedef {[tier:number,u:number,v:number,group:number,id:number|string]} Destination
 * @typedef {{routes: Step[][], routeOrder: string[][], groups:string[][], poi:Row[][],
 *   mountedRopes:number[][], origins:[number,number][], bounds:number[][]}} Places
 * @typedef {{presets: Record<string, Preset>, guideData: Guide}} Heroes
 * @typedef {{archiveRows:[string,string,string,string][],honors:[number,string,string,boolean][],creatures:[string,string,...number[]][]}} Collections
 * @typedef {{armor:(Item & import('./mechanics.js').Armor)[],items:(Item & {category:string})[],recipes:(Item & {cost:[number,number][],armor:number[]})[]}} Equipment
 */
// All URLs resolve relative to this module, including on /owner/project/ deployments.
/** @param {string} name */
async function load(name) {
  const url = new URL('../data/v0.4/' + name + '.json', import.meta.url);
  const r = await fetch(url);
  if (!r.ok) throw Error(name + ' · HTTP ' + r.status);

  return r.json();
}

// Optional diagram support is local to the requested tier. An unavailable
// backing must not prevent opening either camera or poison a later retry.
/** @type {Map<number,Promise<number[]>>} */
const backing = new Map();

/** @param {number} tier */
export function loadBacking(tier) {
  const cached = backing.get(tier);
  if (cached) return cached;

  const request = /** @type {Promise<number[]>} */ (load('backing-' + (tier + 1))).catch(() => {
    backing.delete(tier);

    return [];
  });
  backing.set(tier, request);

  return request;
}

/**
 * @typedef {import('./floor.js').Source} Floor
 * @typedef {{
 *   geometry: Pick<Floor,'data'|'plans'|'outlines'> & {terrainMask:number[], serviceFaces:number[]},
 *   survey: import('./surface.js').Survey & {notes:Record<string,string>},
 *   contours: Floor['contours'],
 *   containers: import('./containers.js').Container[]
 * }} Layers
 */
/**
 * @template {keyof Layers} K
 * @param {K} layer
 * @returns {Promise<Layers[K][]>}
 */
function loadTiers(layer) {
  return Promise.all([1, 2, 3, 4].map((tier) => load(layer + '-' + tier)));
}

const [
  places,
  heroes,
  collections,
  equipment,
  itemNames,
  interiors,
  geometry,
  surveys,
  contours,
  containers,
  lights,
  interactions,
  prefills,
  art,
] = await Promise.all([
  /** @type {Promise<Places>} */ (load('places')),
  /** @type {Promise<Heroes>} */ (load('heroes')),
  /** @type {Promise<Collections>} */ (load('collections')),
  /** @type {Promise<Equipment>} */ (load('items')),
  /** @type {Promise<Record<string,Record<string,string>>>} */ (load('item-names')),
  /** @type {Promise<{items:Row[], props:import('./surface.js').Prop[]}[]>} */ (load('interiors')),
  loadTiers('geometry'),
  loadTiers('survey'),
  loadTiers('contours'),
  loadTiers('containers'),
  /** @type {Promise<import('./map-layers.js').Light[][]>} */ (load('lights')),
  /** @type {Promise<(import('./interactions.js').Interactions & {points:Row[]})[]>} */ (
    load('interactions')
  ),
  /** @type {Promise<Record<string,(string|null)[]>[]>} */ (load('prefills')),
  load('art'),
]).catch((error) => {
  const status = document.getElementById('status');
  if (status)
    status.textContent = translate('Could not load the map. Check your connection and reload.');
  throw error;
});
installArt(art);
// Use the explicit route order even when the JSON rows are rearranged.
places.routes = places.routes.map((rows, n) => {
  const index = new Map(rows.map((row) => [row[6], row]));
  const order = places.routeOrder[n];
  if (
    index.size !== rows.length ||
    order.length !== rows.length ||
    new Set(order).size !== rows.length ||
    order.some((id) => !index.has(id))
  )
    throw Error('Inconsistent route index');

  return order.map((id) => {
    const step = index.get(id);
    if (!step) throw Error('Missing route step');

    return step;
  });
});

export const { routes, groups, poi, origins, bounds } = places;

export const { presets, guideData } = heroes;

export const { archiveRows, honors, creatures } = collections;

export { surveys, contours, containers };

export const data = geometry.map((t) => t.data);

// Keep raw indices stable for the relief's slopes and clips. Only the 2D
// polygon view and fit bounds need a compact list of player-facing rows.
export const planData = geometry.map(({ data, serviceFaces }) => {
  const hidden = new Set(serviceFaces);

  return data.filter(/** @param {number[]} _ @param {number} i */ (_, i) => !hidden.has(i));
});

export const plans = geometry.map((t) => t.plans);

export const outlines = geometry.map((t) => t.outlines);

export const terrainMask = geometry.map((t) => t.terrainMask);

export { equipment, interiors };

export const standalone = location.origin !== local && !webLive;

/** @param {number} group @param {boolean} veil */
export function groupAvailable(group, veil) {
  if (isLiveGroup(group)) return !standalone && !veil;

  return !veil || ![4, 10, 11, 13, 15, 21, 22, 23].includes(group);
}

groups.push(['Items', '#a4e1ef', '◇'], ...layerGroups);
for (const [i, layer] of interiors.entries()) {
  for (const row of poi[i]) {
    if (row[0] !== 7) continue;
    if (/JewelryBox/.test(row[8])) row[4] = 'Jewelry box';
    else if (/Safe/.test(row[8])) row[4] = 'Safe';
    else if (
      /Cupboard|Shelves.*_container|container_(Short|Full|TwoDoors|OneSection|SmallDoor)/.test(row[8])
    )
      row[4] = 'Cabinet';
    else if (/Chest.*Broken/.test(row[8])) row[4] = 'Damaged chest';
  }

  for (const row of layer.items) {
    const name = row[8];
    if (/^Distillery.*Handle/.test(name)) row[4] = 'Tap handle';
    else if (/^Lamp_Yellow/.test(name)) row[4] = 'Yellow lamp';
    else if (/^Lamp_White/.test(name)) row[4] = 'White lamp';
    else if (/^Lamp_Blue/.test(name)) row[4] = 'Blue lamp';
    else if (/^Diary_.*blood/.test(name)) row[4] = 'Bloodstained diary';
    else if (/^Flask_/.test(name)) row[4] = 'Flask';
  }

  poi[i].push(...layer.items, ...interactions[i].points);
}

function localizeCatalog() {
  /** @param {unknown[]} row @param {number[]} indices */
  const convert = (row, indices) => {
    for (const i of indices) {
      const value = row[i];
      if (typeof value === 'string') row[i] = translate(value);
    }
  };

  groups.forEach((group, i) => {
    convert(group, [0]);
    group[2] = markerSymbols[i] ?? group[2];
  });
  for (const markers of poi) for (const m of markers) convert(m, [4]);
  for (const row of routes.flat()) convert(row, [2, 3, 4]);
  for (const row of archiveRows) convert(row, [1, 2]);
  for (const row of honors) convert(row, [1, 2]);
  for (const row of creatures) convert(row, [1]);
  for (const t of guideData.traits) {
    t.name = translate(t.name);
    t.description = translate(t.description);
  }

  for (const key of Object.values(presets))
    for (const t of [...key.skills, ...key.specs]) t.name = translate(t.name);
  for (const list of Object.values(equipment)) {
    for (const item of list) {
      item.search = itemSearch(item, itemNames);
      item.name = translate(item.name);
      if (item.text) item.text = translate(item.text);
    }
  }
}

localizeCatalog();
installTerms(
  gameTerms,
  creatures.map((row) => row[1]),
  guideData.traits.map((t) => t.name),
  archiveRows.map((row) => row[1]),
  Object.values(itemNames[locale]),
);
for (const [tier, rows] of lights.entries())
  poi[tier].push(...rows.map((row) => lightPoint(row, translate)));

export const interactionIndex = interactions.map((scene, tier) => indexInteractions(scene, poi[tier]));

/** @param {number} tier @param {Row|undefined} row @param {boolean} hideStory */
export function linkedPoints(tier, row, hideStory) {
  if (hideStory || !row) return [];

  return interactionIndex[tier].links.get(row[9]) ?? [];
}

const staticRows = poi.slice();
// Standalone only needs translations for keys actually present in the scenes.
const lootCatalog = new Map();

/** @param {string} key */
function indexItem(key) {
  if (lootCatalog.has(key)) return;
  const name = itemNames.en[key];
  lootCatalog.set(key, {
    name: itemNames[locale]?.[key] || name,
    search: itemSearch({ id: key, name }, itemNames),
  });
}

if (!standalone) for (const key of Object.keys(itemNames.en)) indexItem(key);

/** @param {number | undefined} choices */
function sceneLabel(choices) {
  return choices ? translate('Possible loot') + ' (' + choices + ')' : translate('Scene items');
}

// A null slot is a real prefab reference whose name could not be resolved.
// Keep its multiplicity without treating the whole list as known or empty.
lootCatalog.set(null, { name: translate('Unidentified item'), search: '' });
for (const [tier, scene] of staticRows.entries()) {
  for (const row of scene) {
    if (row[0] !== 7) continue;
    const keys = prefills[tier][row[9]];
    if (
      !Array.isArray(keys) ||
      !keys.length ||
      !keys.every((k) => k === null || Object.hasOwn(itemNames.en, k))
    )
      continue;
    for (const key of keys) if (key !== null) indexItem(key);
    // This chest has a character-dependent selection event (docs/LOOT.md).
    const choices = tier === 1 && row[9] === 324458 ? keys.length : undefined;
    row[10] = {
      keys,
      choices,
      hint: sceneLabel(choices) + ' · ' + inventory(keys, lootCatalog, translate),
      search: [...new Set(keys)].map((key) => lootCatalog.get(key).search).join(' '),
    };
  }
}

// Only link item IDs from a verified list. Localized names can be ambiguous.
/** @type {Map<string, Destination[]>} */
export const itemContainers = new Map();
for (const [tier, rows] of staticRows.entries()) {
  for (const [group, u, v, , , , , , , id, meta] of rows) {
    if (group !== 7 || !meta?.keys) continue;
    for (const key of new Set(meta.keys)) {
      if (!key) continue;
      const list = itemContainers.get(key);
      if (list) list.push([tier, u, v, group, id]);
      else itemContainers.set(key, [[tier, u, v, group, id]]);
    }
  }
}

const observedBoxes = new Map();

export let poiRevision = 0;
/** @type {number|null} */
let liveTier = null;

/** @param {import('./live-loot.js').Snapshot | null} frame @param {number} mask */
export function replaceLoot(frame, mask) {
  observedBoxes.clear();
  if (liveTier != null) poi[liveTier] = staticRows[liveTier];
  liveTier = frame ? frame.tier - 1 : null;
  if (frame && liveTier !== null) {
    const scene = staticRows[liveTier];
    const points = lootPoints(frame, origins[liveTier], scene, lootCatalog, translate, mask);
    for (const row of points) {
      const id = row[10]?.containerId;
      if (id != null) observedBoxes.set(id, observedBoxes.has(id) ? null : row[10]);
    }

    poi[liveTier] = scene.concat(points);
  }

  poiRevision++;
}

// Scene Note.Id matches the journal. Never match by title (several pages
// can share one title), or assume an inactive spawn is present in a run.
const titles = new Map(archiveRows.map(([id, name]) => [id, name]));

/** @type {Map<string, Destination>} */
export const notePoints = new Map();
for (const [tier, survey] of surveys.entries()) {
  for (const row of poi[tier]) {
    const key = survey.notes[row[9]];
    if (row[7] !== 'Note' || !titles.has(key)) continue;
    row[4] = translate('Note') + ' · ' + titles.get(key);
    notePoints.set(key, [tier, row[1], row[2], row[0], row[9]]);
  }
}

// Match the selected browser language even if Unity is running in another one.
const names = new Map(
  Object.values(presets)
    .flatMap((p) => [...p.skills, ...p.specs])
    .map((t) => [t.id, t.name]),
);
const traitsById = new Map(guideData.traits.map((t) => [t.id, t]));

/** @param {Progress} p */
export function localizeProgress(p) {
  for (const k of /** @type {const} */ (['skills', 'specs', 'traits', 'books']))
    if (!Array.isArray(p[k])) p[k] = [];
  for (const row of [...p.skills, ...p.specs])
    row.name = names.get(row.id) || translate(row.name) || row.id;
  for (const row of p.traits) {
    const t = traitsById.get(row.id);
    row.name = t?.name || translate(row.name) || row.id;
    row.description = t?.description || translate(row.description ?? '') || '';
  }

  return p;
}

// Use the scene ID only for the join. Titles are localized and not unique.
// Search shows the source requested by the filter. The object card prefers
// a unique Live match, even when the snapshot says empty or unreadable.
/** @param {Metadata} meta @param {boolean} live */
export function contents(meta, live) {
  const keys = meta.keys;

  return {
    source: live ? translate('Live · Contents') : sceneLabel(meta.choices),
    rows: inventoryRows(keys ?? [], lootCatalog),
    state: keys?.length ? '' : inventory(keys ?? null, lootCatalog, translate),
    note: live
      ? ''
      : meta.choices
        ? translate('Depending on your character, the game may remove some items from this list.')
        : translate('Contents can change during a run.'),
  };
}

/**
 * @param {number} tier @param {Row} row @param {boolean} hideStory
 * @returns {{flag?:string, hint:string, stock?:ReturnType<typeof contents>}}
 */
export function pointInfo(tier, row, hideStory) {
  const [group, , , , , chance, active, , name, id] = row;
  if (group === containerLoot && !hideStory)
    return { flag: row[10]?.flag, hint: '', stock: row[10] && contents(row[10], true) };
  if ((group >= 16 && group <= 18) || isLiveGroup(group))
    return hideStory
      ? { flag: !isLiveGroup(group) ? row[10]?.flag : '', hint: '' }
      : (row[10] ?? { hint: '' });
  let stock;
  let hint = '';
  if (!hideStory) {
    // The archive keeper is both a conversation and a later hand-in.
    hint = routes[tier]
      .filter((r) => r[5] === id)
      .map((r) => r[4])
      .join(' ');
    if (!hint && group === 13) {
      /** @type {[RegExp,string][]} */
      const clues = [
        [/Statuehallheroes_Plate/, 'Place the plate on the matching pedestal in the Hall of Heroes.'],
        [/AvallorTomb_WatchersSeal/, 'Take both seals to Avallor’s tomb.'],
        [/Triangle_Door_Key/, 'Take the key to the Temple of Sool gate.'],
        [/Battery_FullRed.*Workbench/, 'Search the workbench and the nearby cupboard.'],
        [/Battery_FullRed.*DeadBody/, 'Search the body.'],
        [/Battery_FullRed.*Rope/, 'Check the cupboard and safe beyond the rope passage.'],
        [/Battery_FullRed.*Grill/, 'Look for the capsule beyond the grate.'],
      ];
      const clue = clues.find(([pattern]) => pattern.test(name));
      if (clue) hint = translate(clue[1]);
    }
  }

  if (!hideStory) {
    const extra = interactionHint(row, linkedPoints(tier, row, false), places.mountedRopes[tier]);
    if (extra) hint = [hint, translate(extra)].filter(Boolean).join(' ');
  }

  if (group === 7 && !hideStory) {
    const seen = tier === liveTier && observedBoxes.get(id);
    if (seen || row[10]?.keys) stock = contents(seen || row[10], !!seen);
    else hint = [hint, translate('The starting contents are unknown.')].filter(Boolean).join(' ');
  }

  const flag = !active
    ? translate('May be absent')
    : chance || group === 15
      ? translate('Possible location')
      : '';

  return { hint, flag, stock };
}
