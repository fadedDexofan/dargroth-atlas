// Keep the display language independent of the language used in the game.
export function normalizeName(value: string) {
  // One index serves all game languages. Lowercasing alone splits
  // Turkish ı / I and German ß / SS across different search terms.
  return value
    .toLowerCase()
    .replaceAll('ı', 'i')
    .replaceAll('ß', 'ss')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[’‘]/gu, "'");
}

export function itemSearch(
  item: { id: string; key?: string; name?: string; text?: string },
  dictionaries: Record<string, Record<string, string>>,
) {
  const key = item.key ?? item.id;
  const labels = Object.values(dictionaries).map((pack) => pack[key]);

  return normalizeName([item.id, key, item.name, item.text, ...labels].join(' '));
}
