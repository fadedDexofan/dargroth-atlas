import type { Row } from './map-layers.js';

// The controller is the only identification Live supplies. Static encounters
// also have CharacterBase.CharacterName from the matching scene transform.
// Skeleton has a journal entry but no separate living placement in this export.
const related = new Map<string, readonly [string, ...string[]]>([
  ['CorpseController', ['creature_corpse_alive']],
  [
    'SpiderController',
    [
      'creature_spider_cave',
      'creature_spider_rot',
      'creature_spider_blood',
      'creature_spider_corpse',
      'spider_depth',
      'spider_Bile_Matriarch',
    ],
  ],
  ['CruelController', ['creature_crael']],
  ['CortController', ['creature_cort']],
  ['NissController', ['creature_niss', 'creature_niss_depth', 'creature_niss_lepro']],
  ['GrueController', ['creature_grue']],
  ['ObserverController', ['creature_observer', 'creature_observer_lepro']],
  ['MeatHtonikaController', ['krovoglot', 'krovoglot_rotten']],
]);

export function creatureSprite(controller: string) {
  return related.get(controller)?.[0];
}

export function identifyCreatures(
  rows: Row[],
  byTransform: ReadonlyMap<number, string>,
  titles: ReadonlyMap<string, string>,
  english: ReadonlyMap<string, string>,
) {
  const seen = new Set<Row[9]>();
  for (const row of rows) {
    if (row[0] !== 22) continue;
    if (seen.has(row[9])) throw Error('Duplicate creature at ' + row[9]);
    seen.add(row[9]);
    const key = typeof row[9] === 'number' ? byTransform.get(row[9]) : undefined;
    const family = row[4];
    const variants = related.get(row[7]);
    if (!variants && !key) continue;
    const title = key && titles.get(key);
    if (!title || !key || !variants?.includes(key)) throw Error('Mismatched creature at ' + row[9]);

    row[4] = title;
    row[10] = { hint: '', creature: key, family, search: [family, english.get(key), key].join(' ') };
  }
  if ([...byTransform.keys()].some((id) => !seen.has(id))) throw Error('Creature locations do not match this tier');
}

export type LocationGroup = { name: string; count: number; id: string; family: string; inactiveTiers: number[] };

export function creatureId(row: Row) {
  return row[10]?.creature ?? row[7];
}

export function creatureLocations(tiers: readonly Row[][]) {
  const cards = new Map<string, LocationGroup>();
  const others = new Map<string, LocationGroup>();
  for (const [tier, rows] of tiers.entries()) {
    const active = new Set<LocationGroup>();
    const inactive = new Set<LocationGroup>();
    for (const row of rows) {
      if (row[0] !== 22) continue;
      const id = creatureId(row);
      const index = row[10]?.creature ? cards : others;
      let group = index.get(id);
      if (!group) {
        group = { id, name: row[4], count: 0, family: row[10]?.family ?? row[4], inactiveTiers: [] };
        index.set(id, group);
      }
      group.count++;
      if (row[6]) active.add(group);
      else inactive.add(group);
    }
    // An inactive object in the scene may be enabled during play. Keep it
    // searchable, but flag tiers without a single initially active location.
    for (const group of inactive) if (!active.has(group)) group.inactiveTiers.push(tier + 1);
  }
  return { cards, others: [...others.values()] };
}

const sight = ['low', 'medium', 'high', 'very high', 'exceptional'];

export function creatureStats(values: readonly number[], translate: (text: string) => string) {
  const [health, vision, debuffs, poison, bleeding] = values;
  const level = vision === undefined ? undefined : sight[vision];
  const immunities = [];
  if (debuffs) immunities.push(translate('Debuffs'));
  if (poison) immunities.push(translate('Poison'));
  if (bleeding) immunities.push(translate('Bleeding'));
  return [
    [translate('Base health'), health === undefined ? '—' : String(health)],
    [translate('Night vision'), level ? translate(level) : '—'],
    [translate('Immunities'), immunities.join(', ') || translate('None listed')],
  ] as const;
}
