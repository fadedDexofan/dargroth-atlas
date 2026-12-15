import { equipment, extraItems, guideData } from './catalog.js';

const items = new Map([...equipment.armor, ...equipment.items, ...extraItems].map((t) => [t.id, t]));

export function validGear(ids: unknown): ids is string[] {
  return (
    Array.isArray(ids) && new Set(ids).size === ids.length && ids.every((id) => typeof id === 'string' && items.has(id))
  );
}

type LiveGear = {
  progress?: { books?: { id: string; read?: boolean | null; held?: boolean | null }[] } | null;
  quest?: { items?: string[] } | null;
};

export function shoppingList(
  wanted: readonly string[],
  armor: string | undefined,
  wishes: readonly string[],
  collected: readonly string[],
  live: LiveGear | null | undefined,
) {
  const books = guideData.books
    .filter((b) => wishes.includes(b.success) || wishes.includes(b.failure))
    .map((b) => b.id);
  const needed = new Set([armor, ...books, ...wanted]);
  const result = [];
  for (const id of needed) {
    if (!id) continue;
    const item = items.get(id);
    if (!item) continue;
    const book = live?.progress?.books?.find((b) => b.id === id);
    const held = book?.held === true || live?.quest?.items?.includes(id) === true;
    const read = book?.read === true && books.includes(id);
    const manual = collected.includes(id);
    result.push({
      item,
      held,
      read,
      manual,
      found: held || read || manual,
      source: id === armor ? 'armor' : books.includes(id) ? 'book' : 'list',
    });
  }

  return result;
}
