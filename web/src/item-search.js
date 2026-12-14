// Keep the display language independent of the language used in the game.
/** @param {string} value */
export function normalizeName(value) {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[’‘]/gu, "'");
}

/**
 * @param {{ id: string, key?: string, name?: string, text?: string }} item
 * @param {Record<string, Record<string, string>>} dictionaries
 */
export function itemSearch(item, dictionaries) {
  const key = item.key ?? item.id;
  const labels = Object.values(dictionaries).map((pack) => pack[key]);

  return normalizeName([item.id, key, item.name, item.text, ...labels].join(' '));
}
