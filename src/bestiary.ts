import type { Row } from './map-layers.js';

// Scene controllers identify a group, not which variant will appear.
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

export type LocationGroup = { name: string; count: number; variants: boolean };

export function creatureLocations(tiers: readonly Row[][]) {
  const groups = new Map<string, LocationGroup>();
  const cards = new Map<string, LocationGroup>();
  const others: LocationGroup[] = [];
  for (const rows of tiers) {
    for (const row of rows) {
      if (row[0] !== 22) continue;
      const controller = row[7];
      const existing = groups.get(controller);
      if (existing) {
        existing.count++;
        continue;
      }
      const names = related.get(controller);
      const group = { name: row[4], count: 1, variants: !!names && names.length > 1 };
      groups.set(controller, group);
      if (names) for (const id of names) cards.set(id, group);
      else others.push(group);
    }
  }
  return { cards, others };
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
