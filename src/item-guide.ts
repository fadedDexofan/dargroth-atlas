import type { Equipment } from './catalog.js';
import { itemSearch } from './item-search.js';

type EquipmentItems = Pick<Equipment, 'items' | 'armor'>;
type NamedItem = Equipment['items'][number] & { search: string };
type GuideItem = Equipment['items'][number] | Equipment['armor'][number];

// These browsing groups use game keys. Only authored records supply stats and locations.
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
  if (key.includes('shield')) return 'shield';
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
