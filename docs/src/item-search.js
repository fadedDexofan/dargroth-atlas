// Keep the display language independent of the language used in the game.
export function normalizeName(value) {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[’‘]/gu, "'");
}

export function itemSearch(item, dictionaries) {
  const key = item.key ?? item.id;
  const labels = Object.values(dictionaries).map((pack) => pack[key]);

  return normalizeName([item.id, key, item.name, item.text, ...labels].join(' '));
}
