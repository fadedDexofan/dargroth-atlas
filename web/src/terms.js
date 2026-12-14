// Only match authored prose. Names in catalogs and personal notes have separate render paths.
export const englishTerms = {
  character: [
    'Aygred',
    'Berred',
    'Teralixor',
    'Yargee',
    'Avallor',
    'Three-Headed One',
    'Chief Architect',
    'Architect',
    'Shadow Guardian',
    'Cedric',
    'Cédric',
    'paladin',
    'warrior',
    'bell ringer',
    'keeper',
    'keepers',
    'spirit',
    'Kort',
    'Four Towers adept',
    'Diva',
  ],
  place: [
    'Crimson Swords camp',
    'Temple of Sool',
    'Hall of Heroes',
    'Avallor’s tomb',
    'Forge',
    'Deep Forge',
    'Dargroth',
    'old library',
    'Forbidden Archive',
    'library',
    'alchemy room',
    'Yargee’s room',
    'armory',
    'workshop',
    'lair',
    'east wing',
    'hidden passage',
    'prison',
    'kitchen',
    'barracks',
    'temple',
    'central hall',
    'maze',
    'northern maze',
    'southern maze',
    'lower maze',
    'crawlspace',
    'Abyss',
  ],
  item: [
    'armory key',
    'Architect’s key',
    'triangular key',
    'key',
    'bandage',
    'healing potion',
    'potion',
    'artifact',
    'grindstone',
    'Collider spheres',
    'sphere',
    'spheres',
    'red sphere',
    'green sphere',
    'red and green spheres',
    'skull',
    'seals',
    'red and blue seals',
    'plate',
    'plates',
    'red capsules',
    'Stellar Anvil artifact',
    'rope',
    'lamp',
    'lantern',
    'crossbow',
    'axes',
    'hammers',
    'healing potions',
    'lockpick',
    'torch',
    'armor',
    'shield',
    'talisman',
    'ring',
    'elixir',
    'amulet',
    'capsule',
    'light sources',
  ],
  mechanism: [
    'great bell',
    'bell',
    'lever',
    'hidden door',
    'grate',
    'grates',
    'wall lock',
    'wall socket',
    'switches',
    'trap',
    'traps',
    'bear trap',
    'switch',
    'Astral Collider',
    'Collider',
    'consoles',
    'temple gate',
    'gate',
    'obelisk',
    'pedestal',
    'pedestals',
    'chalice',
    'burial altar',
    'legendary weapon chest',
    'Heart of the Forge',
    'Stellar Anvil',
    'anvil',
    'safe',
    'cupboard',
    'cupboards',
    'lift',
    'southeast statue',
    'southwest statue',
    'northwest statue',
    'northeast statue',
    'statue',
    'statues',
    'mechanism',
    'mechanisms',
    'Beacon',
    'portal',
    'sockets',
    'workbench',
    'chest',
    'altar',
    'sarcophagus',
  ],
  book: [
    'bloodstained diary page',
    'diary page',
    'keeper’s note',
    'keepers’ notes',
    'Architect’s notes',
    'Chief Architect’s Notes',
    'Four Towers adept’s diary',
    'Avallor’s Testament',
    'Testament',
    'Berred’s notes',
    'page of the Four Towers adept’s diary',
    'The Great Engineer',
    'The Forbidden Archive',
    'The Last Copy',
    'Three Voices',
    'Grallion',
    'Bound Books',
    'five books',
    'book',
    'books',
    'grimoires',
    'grimoire',
    'note',
    'letter',
    'journal',
    'diary',
  ],
  stat: [
    'Health',
    'Stamina',
    'Darkness',
    'Strength',
    'Dexterity',
    'Perception',
    'Willpower',
    'Stealth',
    'stealth attack',
    'vision radius',
    'movement speed',
    'Will checks',
    'dodge',
    'dangerous rest',
    'intrusion',
    'negative trait',
    'Evasion',
    'Defense',
    'Cheerfulness',
    'Bleeding',
    'Poisoning',
    'Night vision',
    'fright',
    'curse',
    'corruption',
    'pedestal blessing',
    'blessing',
    'overload',
    'overloaded',
    'fear',
    'accuracy',
    'exhaustion',
    'poison',
    'damage',
    'lockpicking',
  ],
};

// Folding stays length-preserving in the two supported interface languages.
// Retain offsets into the exact source so copying and text search still work.
/** @param {string} text */
function fold(text) {
  return text.toLowerCase().replaceAll('’', "'").replaceAll('\u0451', '\u0435');
}

/**
 * @param {Record<string, string[]>} groups
 * @returns {(text: string) => {kind: string | undefined, start: number, end: number}[]}
 */
export function makeMatcher(groups) {
  /** @type {Map<string, string>} */
  const phrases = new Map();
  for (const [kind, names] of Object.entries(groups))
    for (const name of names) {
      const key = fold(name);
      if (key && !phrases.has(key)) phrases.set(key, kind);
    }

  const pattern = [...phrases.keys()]
    .sort((a, b) => b.length - a.length)
    .map((key) => key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|');
  const words = new RegExp(
    '(?<![\\p{L}\\p{M}\\p{N}_])(' + pattern + ')(?![\\p{L}\\p{M}\\p{N}_])',
    'gu',
  );

  return (text) =>
    Array.from(fold(text).matchAll(words), (match) => ({
      kind: phrases.get(match[0]),
      start: match.index,
      end: match.index + match[0].length,
    }));
}

/** @type {ReturnType<typeof makeMatcher> | undefined} */
let matchTerms;

/**
 * @param {typeof englishTerms | null | undefined} terms
 * @param {string[]} creatures
 * @param {string[]} traits
 * @param {string[]} books
 * @param {string[]} items
 */
export function installTerms(terms, creatures, traits, books, items) {
  const glossary = terms ?? englishTerms;
  // Single common words in titles can have unrelated meanings in a sentence.
  /** @param {string[]} names */
  const compound = (names) => names.filter((name) => name?.includes(' '));
  matchTerms = makeMatcher({
    ...glossary,
    character: [...glossary.character, ...creatures],
    stat: [...glossary.stat, ...compound(traits)],
    book: [...glossary.book, ...compound(books)],
    item: [...glossary.item, ...compound(items)],
  });
}

// Use only on a plain label, before attaching any interactive descendants.
/**
 * @template {Element} T
 * @param {T} node
 * @returns {T}
 */
export function emphasize(node) {
  const text = node.textContent;
  if (!text || !matchTerms) return node;
  const matches = matchTerms(text);
  if (!matches.length) return node;
  const fragment = document.createDocumentFragment();
  let cursor = 0;
  for (const { kind, start, end } of matches) {
    if (start > cursor) fragment.append(text.slice(cursor, start));
    const label = document.createElement('strong');
    label.className = 'gameTerm';
    label.dataset.term = kind;
    label.textContent = text.slice(start, end);
    fragment.append(label);
    cursor = end;
  }

  if (cursor < text.length) fragment.append(text.slice(cursor));
  node.replaceChildren(fragment);

  return node;
}
