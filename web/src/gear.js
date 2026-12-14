import { equipment, guideData } from './catalog.js';

const items = new Map([...equipment.armor, ...equipment.items].map((t) => [t.id, t]));

/**
 * @param {unknown} ids
 * @returns {ids is string[]}
 */
export function validGear(ids) {
  return (
    Array.isArray(ids) &&
    new Set(ids).size === ids.length &&
    ids.every((id) => typeof id === 'string' && items.has(id))
  );
}

/**
 * @typedef {{
 *   progress?: { books?: { id: string, read?: boolean|null, held?: boolean|null }[] } | null,
 *   quest?: { items?: string[] } | null
 * }} LiveGear
 * @param {readonly string[]} wanted
 * @param {string | undefined} armor
 * @param {readonly string[]} wishes
 * @param {readonly string[]} collected
 * @param {LiveGear | null | undefined} live
 */
export function shoppingList(wanted, armor, wishes, collected, live) {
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
