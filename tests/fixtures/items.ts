import type { Destination, Equipment } from '#atlas/catalog';
import type { ItemDimensions } from '#atlas/item-guide';
import { vi } from 'vitest';
import guide from '../../web/data/v0.4/items.json' with { type: 'json' };
export { locale, translate } from '#tests/fixtures/language';

// Keep the full armor catalog while isolating the run, inventory and navigation.
export const equipment: Equipment = {
  armor: guide.armor.map((item) => ({ ...item, search: item.name })),
  items: [],
  recipes: [],
};
export const extraItems: Equipment['items'] = [];
export const poi = [];
export const possibleContainers = new Set<Destination[4]>();
export const guideData = { books: [] };
export const itemDimensions = new Map<string, ItemDimensions>();
export const itemLocations = new Map<string, Destination[]>();
export const bookSteps = {};
export const atlasState = { bookWishes: [] };
export const planClass = () => true;
export const standalone = true;
export const readGear = vi.fn(() => guide.armor.map((item) => item.id));
export const read = (key: string, fallback: unknown) => (key === 'gear' ? readGear() : fallback);
export const emptyConfig = () => ({});

const unused = undefined;
export { unused as $, unused as info, unused as save, unused as jumpTo, unused as go };
