import { suspendedAnchors } from './surface.js';
import { areas, validZones } from './zones.js';
import { additionalItems, scenePickup, stuckItem, type ItemDimensions } from './item-guide.js';
import { readGuides } from './guide-data.js';
import { identifyCreatures } from './bestiary.js';
import { entry } from './entry.js';
import type { Snapshot } from './live-loot.js';
import type { Interactions } from './interactions.js';
import type { Container } from './containers.js';
import type { Survey, Prop } from './surface.js';
import type { Armor } from './mechanics.js';
import type { Source as Floor } from './floor.js';
import type { Metadata, Row, Light } from './map-layers.js';
import { local, webLive } from './bridge.js';
import { installTerms } from './terms.js';
import { installArt } from './art.js';
import { indexInteractions, interactionHint, pouchPoints } from './interactions.js';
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

export type { Row };
type Step = [number, number, string, string, string, number | null, string];
type Entry = { id: string; name: string; description?: string };
type Item = { id: string; name: string; search?: string; text?: string; key?: string };
export type Skill = Entry & { level: number; perk: boolean; goal?: number; value?: number };
type Spec = Entry & { value: number; base: number; max?: number };
export type Trait = Entry & {
  description: string;
  negative: boolean;
  book: boolean;
  state: string;
  queue: number;
  value: number | null;
  goal: number | null;
};
type Book = {
  id: string;
  read: boolean | null;
  held: boolean | null;
  success: string;
  failure: string;
};
type Preset = { skills: Skill[]; specs: Spec[] };
type Guide = { traits: Trait[]; books: Book[]; limit: number; used: number; queued: number };
export type Progress = Guide & Preset & { class: string; stats?: Record<string, boolean | number> | null };
export type Destination = [tier: number, u: number, v: number, group: number, id: number | string];
type Places = {
  routes: Step[][];
  routeOrder: string[][];
  groups: [string, string, string][];
  poi: Row[][];
  mountedRopes: number[][];
  origins: [number, number][];
  bounds: [number, number, number, number][];
};
type Heroes = { presets: Record<string, Preset>; guideData: Guide };
type Collections = {
  archiveRows: [string, string, string, string][];
  honors: [number, string, string, boolean][];
  creatures: [string, string, ...number[]][];
};
export type Equipment = {
  armor: (Item & Armor)[];
  items: (Item & { category: string })[];
  recipes: (Item & { cost: [number, number][]; armor: number[] })[];
};

// All URLs resolve relative to this module, including on /owner/project/ deployments.

async function load(name: string) {
  const url = new URL('../data/v0.4/' + name + '.json', import.meta.url);
  const r = await fetch(url);
  if (!r.ok) throw Error(name + ' · HTTP ' + r.status);

  return r.json();
}

function isArt(value: unknown): value is Parameters<typeof installArt>[0] {
  if (value === null) return true;
  if (
    typeof value !== 'object' ||
    !('sprites' in value) ||
    !Array.isArray(value.sprites) ||
    !('keys' in value) ||
    !value.keys ||
    typeof value.keys !== 'object' ||
    Array.isArray(value.keys)
  )
    return false;
  const sprites: unknown[] = value.sprites;

  return (
    (!('models' in value) || typeof value.models === 'boolean') &&
    (!('world' in value) || typeof value.world === 'boolean') &&
    sprites.every((sprite) => typeof sprite === 'string') &&
    Object.values(value.keys).every(
      (index: unknown) => typeof index === 'number' && Number.isInteger(index) && index >= 0 && index < sprites.length,
    )
  );
}

// Optional diagram support is local to the requested tier. An unavailable
// backing must not prevent opening either camera or poison a later retry.
const backing: Map<number, Promise<number[]>> = new Map();

export function loadBacking(tier: number) {
  const cached = backing.get(tier);
  if (cached) return cached;

  const request = (load('backing-' + (tier + 1)) as Promise<number[]>).catch(() => {
    backing.delete(tier);

    return [];
  });
  backing.set(tier, request);

  return request;
}

async function readAreas() {
  const value: unknown = await load('zones');
  if (!validZones(value)) throw Error('Invalid area data');
  return value;
}

type Layers = {
  geometry: Pick<Floor, 'data' | 'plans' | 'outlines'> & {
    terrainMask: number[];
    serviceFaces: number[];
  };
  survey: Survey & { notes: Record<string, string> };
  contours: Floor['contours'];
  containers: Container[];
};

function loadTiers<K extends keyof Layers>(layer: K): Promise<Layers[K][]> {
  return Promise.all([1, 2, 3, 4].map((tier) => load(layer + '-' + tier)));
}

const [
  areaData,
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
  guideIndex,
  art,
] = await Promise.all([
  readAreas(),
  load('places') as Promise<Places>,
  load('heroes') as Promise<Heroes>,
  load('collections') as Promise<Collections>,
  load('items') as Promise<Equipment>,
  load('item-names') as Promise<Record<string, Record<string, string>>>,
  load('interiors') as Promise<{ items: Row[]; props: Prop[] }[]>,
  loadTiers('geometry'),
  loadTiers('survey'),
  loadTiers('contours'),
  loadTiers('containers'),
  load('lights') as Promise<Light[][]>,
  load('interactions') as Promise<
    (Interactions & { pouches: unknown; points: Row[]; tapHandles: Record<string, number> })[]
  >,
  load('prefills') as Promise<Record<string, (string | null)[]>[]>,
  load('guides').then(readGuides),
  load('art').then((value: unknown) => {
    if (!isArt(value)) throw Error('Invalid art index');

    return value;
  }),
]);
installArt(art);
// Use the explicit route order even when the JSON rows are rearranged.
places.routes = places.routes.map((rows, n) => {
  const index = new Map(rows.map((row) => [row[6], row]));
  const order = places.routeOrder[n];
  if (
    !order ||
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

export function classPreset(id: string) {
  const preset = presets[id];
  if (!preset || !Object.hasOwn(presets, id)) throw RangeError('Unknown class ' + id);
  return preset;
}

export const { archiveRows, honors, creatures } = collections;

export { surveys, contours, containers };

export const data = geometry.map((t) => t.data);

// Keep raw indices stable for the relief's slopes and clips. Only the 2D
// polygon view and fit bounds need a compact list of player-facing rows.
export const planData = geometry.map(({ data, serviceFaces }) => {
  const hidden = new Set(serviceFaces);

  return data.filter((_: number[], i: number) => !hidden.has(i));
});

export const plans = geometry.map((t) => t.plans);

export const outlines = geometry.map((t) => t.outlines);

export const terrainMask = geometry.map((t) => t.terrainMask);

export { equipment, interiors };
export const suspended = interiors.map(({ props }) => suspendedAnchors(props));

export const standalone = location.origin !== local && !webLive;

export function groupAvailable(group: number, veil: boolean) {
  if (group === 9) return false; // Retired group; keep subsequent IDs stable.
  if (isLiveGroup(group)) return !standalone && !veil;

  return !veil || ![4, 10, 11, 13, 15, 21, 22, 23].includes(group);
}

groups.push(['Items', '#a4e1ef', '◇'], ...layerGroups);
const waterSearch = itemSearch({ id: 'water' }, itemNames);
for (const [i, layer] of interiors.entries()) {
  const rows = entry(poi, i);
  const scene = entry(interactions, i);
  for (const row of rows) {
    if (row[7] === 'SleepingPlace' && typeof row[9] === 'number' && scene.unsafeRest.includes(row[9]))
      row[4] = 'Unsafe rest site';
    if (row[0] !== 7) continue;
    if (/JewelryBox/.test(row[8])) row[4] = 'Jewelry box';
    else if (/Safe/.test(row[8])) row[4] = 'Safe';
    else if (/Cupboard|Shelves.*_container|container_(Short|Full|TwoDoors|OneSection|SmallDoor)/.test(row[8]))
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

  // ReservoirTapAction.Init can move TapItem into a nearby container.
  // Its editor position is a search alias for the tap, not guaranteed loot.
  const handles = new Set<number | string>();
  for (const tap of scene.points) {
    if (tap[7] !== 'ReservoirTapAction') continue;
    const id = scene.tapHandles[tap[9]];
    if (id === undefined) continue;
    const handle = layer.items.find((row) => row[9] === id && row[7] === 'HandItem');
    if (!handle) continue;
    handles.add(id);
    tap[10] = {
      aliasId: id,
      hint: '',
      search: [id, handle[8], 'Tap handle', translate('Tap handle'), waterSearch].join(' '),
    };
  }
  rows.push(...layer.items.filter((row) => !handles.has(row[9])), ...scene.points);
}

function localizeCatalog() {
  const convert = (row: unknown[], indices: number[]) => {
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

  for (const key of Object.values(presets)) for (const t of [...key.skills, ...key.specs]) t.name = translate(t.name);
  for (const list of Object.values(equipment)) {
    for (const item of list) {
      item.search = itemSearch(item, itemNames);
      item.name = translate(item.name);
      if (item.text) item.text = translate(item.text);
    }
  }
}

export const creatureNames = new Map(creatures.map(([id, name]) => [id, name]));
localizeCatalog();
export const itemDimensions: ReadonlyMap<string, ItemDimensions> = guideIndex.items;
const creatureTitles = new Map(creatures.map(([id, name]) => [id, name]));
for (const [tier, rows] of poi.entries())
  identifyCreatures(rows, entry(guideIndex.creatures, tier), creatureTitles, creatureNames);
export const extraItems = additionalItems(equipment, itemNames, locale);
const extraKeys = new Set(extraItems.map((item) => item.id));
for (const key of itemDimensions.keys()) if (!extraKeys.has(key)) throw Error('Unknown item dimensions for ' + key);
function itemDictionary(code: string) {
  const names = itemNames[code];
  if (!names) throw Error('Missing item dictionary for ' + code);
  return names;
}
const englishNames = itemDictionary('en');
const localizedNames = itemDictionary(locale);
installTerms(
  gameTerms,
  creatures.map((row) => row[1]),
  guideData.traits.map((t) => t.name),
  archiveRows.map((row) => row[1]),
  Object.values(localizedNames),
);
for (const [tier, rows] of lights.entries()) entry(poi, tier).push(...rows.map((row) => lightPoint(row, translate)));

const lootCatalog = new Map<string | null, { name: string; search: string }>();

function indexItem(key: string) {
  const cached = lootCatalog.get(key);
  if (cached) return cached;
  const name = englishNames[key];
  if (name === undefined || !Object.hasOwn(englishNames, key)) throw Error('Missing item name for ' + key);
  const item = {
    name: localizedNames[key] || name,
    search: itemSearch({ id: key, name }, itemNames),
  };
  lootCatalog.set(key, item);
  return item;
}

if (!standalone) for (const key of Object.keys(englishNames)) indexItem(key);

for (const [tier, scene] of interactions.entries()) {
  const rows = entry(poi, tier);
  rows.push(...pouchPoints(scene.pouches, rows, indexItem('BagOfCoins')));
}

export const interactionIndex = interactions.map((scene, tier) => indexInteractions(scene, entry(poi, tier)));

export const zoneLayers = areaData.map((data, tier) => areas(data, entry(poi, tier), entry(interactionIndex, tier)));

export function linkedPoints(tier: number, row: Row | undefined, hideStory: boolean) {
  if (hideStory || !row) return [];

  return entry(interactionIndex, tier).links.get(row[9]) ?? [];
}

const staticRows = poi.slice();
// Standalone only needs translations for keys actually present in the scenes.
function sceneLabel(choices: number | undefined) {
  return choices ? translate('Possible loot') + ' (' + choices + ')' : translate('Scene items');
}

// A null slot is a real prefab reference whose name could not be resolved.
// Keep its multiplicity without treating the whole list as known or empty.
lootCatalog.set(null, { name: translate('Unidentified item'), search: '' });
for (const [tier, scene] of staticRows.entries()) {
  for (const row of scene) {
    if (row[0] !== 7) continue;
    const keys = entry(prefills, tier)[row[9]];
    if (!Array.isArray(keys) || !keys.length || !keys.every((k) => k === null || Object.hasOwn(englishNames, k)))
      continue;
    for (const key of keys) if (key !== null) indexItem(key);
    // This chest has a character-dependent selection event (docs/LOOT.md).
    const choices = tier === 1 && row[9] === 324474 ? keys.length : undefined;
    row[10] = {
      keys,
      ...(choices === undefined ? {} : { choices }),
      hint: sceneLabel(choices) + ' · ' + inventory(keys, lootCatalog, translate),
      search: [...new Set(keys)].map((key) => lootCatalog.get(key)?.search).join(' '),
    };
  }
}

// Only link item IDs from a verified list. Localized names can be ambiguous.
export const itemLocations: Map<string, Destination[]> = new Map();
export const possibleContainers = new Set<number | string>();
function indexLocation(key: string, point: Destination) {
  const list = itemLocations.get(key);
  if (list) list.push(point);
  else itemLocations.set(key, [point]);
}

for (const [tier, rows] of staticRows.entries()) {
  const loose = entry(guideIndex.pickups, tier);
  const sizes = entry(guideIndex.pickupSizes, tier);
  const seen = new Set<number>();
  for (const row of rows) {
    const [group, u, v, , , , , , , id, meta] = row;
    if (group === 15 && typeof id === 'number') {
      if (seen.has(id)) throw Error('Duplicate item at ' + id);
      seen.add(id);
      const key = loose.get(id);
      if (!key) continue;
      if (!row[6]) throw Error('Inactive item at ' + id);
      loose.delete(id);
      const item = indexItem(key);
      const size = sizes.get(id);
      indexLocation(key, [tier, u, v, group, id]);
      // Preserve the original title as an alias and keep the scene's
      // activation flag so the zoom layer can still reveal this point.
      row[10] = {
        search: item.search + ' ' + row[4],
        ...(size ? { sizeLabel: translate('Size') + ' ' + size } : {}),
        hint: stuckItem(tier, id)
          ? translate('You may need Strength to pull this item free.')
          : translate('You may find a different item here or none at all.'),
        item: key,
      };
      row[4] = item.name;
      continue;
    }
    // Water is a refill at the reservoir, not a pickup at the movable handle.
    if (group === 21 && row[7] === 'ReservoirTapAction') {
      indexLocation('water', [tier, u, v, group, id]);
      continue;
    }
    if (group !== 7) {
      if (group !== 11 && group !== 22) continue;
      const pickup = scenePickup(tier, row);
      if (!pickup) continue;
      const [key, holder] = pickup;
      indexLocation(key, [tier, u, v, group, id]);
      // Keep journal titles and the carrier's name. Their item names are
      // search aliases, just like the translated contents of a chest.
      const item = indexItem(key);
      if (row[7] === 'Key') row[4] = item.name;
      let hint = '';
      if (holder === 'body') hint = translate('Search the nearby body.');
      if (holder === 'pack') hint = translate('Check the nearby backpack.');
      if (holder === 'creature') hint = translate('Possible loot') + ' · ' + item.name + '.';
      row[10] = { ...meta, hint, search: [meta?.search, item.search].filter(Boolean).join(' ') };
      continue;
    }
    if (meta?.item) indexLocation(meta.item, [tier, u, v, group, id]);
    if (!meta?.keys) continue;
    if (meta.choices) possibleContainers.add(id);
    const point: Destination = [tier, u, v, group, id];
    for (const key of new Set(meta.keys)) if (key) indexLocation(key, point);
  }
  if (loose.size) throw Error('Item locations do not match this tier');
}

const observedBoxes = new Map<number | string, Metadata | null>();

export let poiRevision = 0;

let liveTier: number | null = null;

export function replaceLoot(frame: Snapshot | null, mask: number) {
  observedBoxes.clear();
  if (liveTier != null) poi[liveTier] = entry(staticRows, liveTier);
  liveTier = frame ? frame.tier - 1 : null;
  if (frame && liveTier !== null) {
    const scene = entry(staticRows, liveTier);
    const points = lootPoints(frame, entry(origins, liveTier), scene, lootCatalog, translate, mask);
    for (const row of points) {
      const meta = row[10];
      if (meta?.containerId == null) continue;
      const id = meta.containerId;
      observedBoxes.set(id, observedBoxes.has(id) ? null : meta);
    }

    poi[liveTier] = scene.concat(points);
  }

  poiRevision++;
}

// Scene Note.Id matches the journal. Never match by title (several pages
// can share one title), or assume an inactive spawn is present in a run.
const titles = new Map(archiveRows.map(([id, name]) => [id, name]));

export const notePoints: Map<string, Destination> = new Map();
for (const [tier, survey] of surveys.entries()) {
  for (const row of entry(poi, tier)) {
    const key = survey.notes[row[9]];
    if (row[7] !== 'Note' || key === undefined) continue;
    const title = titles.get(key);
    if (!title) continue;
    row[4] = translate('Note') + ' · ' + title;
    // The Forge Master’s Diary belongs to this Krael's inventory. Keep
    // the serialized marker addressable by ID, but locate the carrier.
    if (tier === 2 && key === 'n303' && row[9] === 354776) {
      const carrier = entry(poi, tier).find((r) => r[9] === 332421 && r[7] === 'CruelController');
      const meta = carrier?.[10];
      if (carrier && meta) {
        row[10] = { hint: translate('A Krael may be carrying this diary. It can move away from here.') };
        meta.recordTitle = title;
        meta.hint = translate('Possible loot') + ' · ' + title + ' (' + indexItem('note_bloody').name + ').';
        notePoints.set(key, [tier, carrier[1], carrier[2], carrier[0], carrier[9]]);
        continue;
      }
    }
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

export function localizeProgress(p: Progress) {
  for (const k of ['skills', 'specs', 'traits', 'books'] as const) if (!Array.isArray(p[k])) p[k] = [];
  for (const row of [...p.skills, ...p.specs]) row.name = names.get(row.id) || translate(row.name) || row.id;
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
export function contents(meta: Metadata, live: boolean) {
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

export function pointInfo(
  tier: number,
  row: Row,
  hideStory: boolean,
): { flag?: string; hint: string; stock?: ReturnType<typeof contents> } {
  const [group, , , , , chance, active, , name, id] = row;
  const details = row[10];
  if (group === containerLoot && !hideStory) {
    if (!details) return { hint: '' };
    return { flag: details.flag ?? '', hint: '', stock: contents(details, true) };
  }

  if ((group >= 16 && group <= 18) || isLiveGroup(group)) {
    if (hideStory) return { flag: isLiveGroup(group) ? '' : (details?.flag ?? ''), hint: '' };
    return details ?? { hint: '' };
  }

  let stock;
  let hint = '';
  if (!hideStory) {
    // The archive keeper is both a conversation and a later hand-in.
    hint = entry(routes, tier)
      .filter((r) => r[5] === id)
      .map((r) => r[4])
      .join(' ');
    if (!hint && group === 13) {
      const clues: [RegExp, string][] = [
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
    if ((group === 11 || group === 15 || group === 22) && details?.hint)
      hint = [details.hint, hint].filter(Boolean).join(' ');
    const extra = interactionHint(
      row,
      linkedPoints(tier, row, false),
      places.mountedRopes[tier],
      entry(interactionIndex, tier).unsafeRest,
    );
    if (extra) hint = [hint, translate(extra)].filter(Boolean).join(' ');
  }

  if (group === 7 && !hideStory) {
    const seen = tier === liveTier ? observedBoxes.get(id) : null;
    if (seen) stock = contents(seen, true);
    else if (row[10]?.keys) stock = contents(row[10], false);
    else if (details?.item === 'BagOfCoins') hint = translate('Empty pouches can disappear.');
    else hint = [hint, translate('The starting contents are unknown.')].filter(Boolean).join(' ');
  }

  const flag = !active
    ? translate(group === 22 ? 'Initially inactive' : 'May be absent')
    : chance || group === 15
      ? translate('Possible location')
      : '';

  return stock ? { hint, flag, stock } : { hint, flag };
}
