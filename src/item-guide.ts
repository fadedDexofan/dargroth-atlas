import type { Equipment, Row } from './catalog.js';
import { itemSearch } from './item-search.js';

type EquipmentItems = Pick<Equipment, 'items' | 'armor'>;
type NamedItem = Equipment['items'][number] & { search: string };
type GuideItem = Equipment['items'][number] | Equipment['armor'][number];

export type ItemDimensions = { sizes: string[]; weights: number[] };

// Some definitions share a name but differ in size or weight. Generated
// weights are absent, while a single zero is a confirmed base weight.
export function itemMeasures(
  dimensions: ItemDimensions | undefined,
  translate: (text: string) => string,
  fmt: (value: number) => string,
) {
  if (!dimensions) return '';
  const { sizes, weights } = dimensions;
  const or = translate(' or ');
  const size = translate('Size') + ' ' + sizes.join(or);
  return weights.length ? translate('Weight') + ' ' + weights.map(fmt).join(or) + ' · ' + size : size;
}

// Use prefixes only for browsing categories.
function family(key: string) {
  if (key.startsWith('key_')) return 'key';
  if (key.startsWith('lamp_') || key === 'ghost_lantern') return 'light';
  if (/^(book|note|diary)_/.test(key) || key === 'armor_improvement_scheme') return 'reading';
  if (
    /^(crowbar|handtool|trap)_/.test(key) ||
    ['oiler_tool', 'picklock', 'repair_tool', 'grindstone_usual', 'rope_usual'].includes(key)
  )
    return 'tool';
  if (/^(alcohol|flask|bottle)_/.test(key) || ['bandage', 'surgical_kit', 'water'].includes(key)) return 'supply';
  if (key === 'amulet_darkness_resistance') return 'charm';
  if (key.includes('shield')) return 'shield';
  if (['bone_sharpen', 'powerful_bone', 'skull_on_bone'].includes(key)) return 'weapon';
  if (/^(weapon|bolt)_|(?:^|_)(axe|sword|knife\d*|dagger|hammer|crossbow|spear)(?:_|$)/i.test(key)) return 'weapon';
  return 'other';
}

export function additionalItems(
  equipment: EquipmentItems,
  names: Record<string, Record<string, string>>,
  locale: string,
): NamedItem[] {
  const english = names.en;
  if (!english) throw Error('Missing English item dictionary');
  const localized = names[locale];
  const known = new Set<string>();
  for (const item of [...equipment.items, ...equipment.armor]) {
    known.add(item.id);
    if (item.key) known.add(item.key);
  }

  const extra: NamedItem[] = [];
  for (const [id, label] of Object.entries(english)) {
    if (known.has(id)) continue;
    const name = localized?.[id] || label;
    extra.push({ id, name, category: family(id), search: itemSearch({ id, name }, names) });
  }
  const collator = new Intl.Collator(locale);
  return extra.sort((a, b) => collator.compare(a.name, b.name));
}

export function itemCategory(item: GuideItem) {
  return 'kind' in item ? 'armor' : item.category;
}

// Several individual armor pieces share a translation key. Keep each planner
// ID. A blacksmith plan supplies the cost for its existing enhancement.
export function itemGuide(equipment: Equipment, extra: Equipment['items']) {
  const items: GuideItem[] = [...equipment.armor, ...equipment.items, ...extra];
  const plans = new Map(equipment.recipes.map((plan) => [plan.id, plan]));
  const names = new Set<string>();
  const duplicates = new Set<string>();
  const groups = new Map<string, GuideItem[]>([['all', items]]);
  for (const item of items) {
    if (names.has(item.name)) duplicates.add(item.name);
    names.add(item.name);
    const category = itemCategory(item);
    const group = groups.get(category);
    if (group) group.push(item);
    else groups.set(category, [item]);
  }
  groups.set(
    'recipes',
    items.filter((item) => plans.has(item.id)),
  );
  return { items, plans, groups, duplicates };
}

// Spark 0.4.0.2, by tier and transform. HandItem keys come from the scene
// components. Omit all pickups already represented by a chest in prefills.
// For bodies and the backpack there is only an item marker near the holder.
// The moving carrier has its own marker, so use that instead of note #354765.
type Pickup = [key: string, holder?: 'body' | 'pack' | 'creature'];
const pickups: readonly Record<number, Pickup>[] = [
  {
    191346: ['note_diary_page'],
    191347: ['note_diary_page'],
    191348: ['note_diary_page'],
    213224: ['key_bronze', 'body'],
    235331: ['note_bloody'],
    249609: ['note_usual', 'body'],
    273725: ['note_bloody'],
    275958: ['note_bloody'],
    288000: ['note_usual', 'body'],
    302037: ['note_usual'],
    320914: ['note_bloody', 'body'],
    328895: ['note_usual'],
  },
  {
    245066: ['key_usual', 'body'],
    252404: ['note_bloody'],
    256520: ['key_mechanics', 'body'],
    260332: ['key_metal', 'body'],
    312173: ['note_usual', 'pack'],
    466309: ['note_bloody'],
  },
  {
    254883: ['key_usual', 'body'],
    263752: ['key_mechanics', 'body'],
    266862: ['key_metal', 'body'],
    266863: ['key_metal', 'body'],
    275383: ['key_gold', 'body'],
    279996: ['key_bronze', 'body'],
    332410: ['note_bloody', 'creature'],
    354764: ['note_bloody'],
    394978: ['note_usual'],
    429136: ['note_usual'],
    475272: ['note_bloody'],
  },
  {
    313900: ['note_usual'],
    435622: ['note_usual'],
    471544: ['note_usual'],
    474317: ['note_usual'],
  },
];

// StuckItem belongs to a specific scene object, not every item of that type.
// The manual pickup checks current Strength. The required value is not exported.
export function stuckItem(tier: number, transform: number) {
  return (
    (tier === 0 && (transform === 184129 || transform === 187724 || transform === 213014)) ||
    (tier === 1 && transform === 247953)
  );
}

export function scenePickup(tier: number, row: Row) {
  const [group, , , , , , active, tag, , id] = row;
  if (!active || typeof id !== 'number' || (group !== 11 && group !== 22)) return;
  const pickup = pickups[tier]?.[id];
  if (!pickup) return;
  if (pickup[1] === 'creature') return group === 22 && tag === 'CruelController' ? pickup : undefined;
  // A quest action can share the note's transform, e.g. #235331 on tier I.
  const expected = pickup[0].startsWith('key_') ? 'Key' : 'Note';
  if (group === 11 && tag === expected) return pickup;
}
