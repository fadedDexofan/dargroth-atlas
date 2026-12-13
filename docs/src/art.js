// The optional art edition supplies one local sprite table for all languages.
// Never put live item keys in URLs, the worker cache or persisted profiles.
let table;

export function installArt(data) {
  table = data;
}

export function bundledModels() {
  return table?.models === true;
}

export function bundledWorld() {
  return bundledModels() && table.world === true;
}

const creatureKeys = new Map([
  ['CorpseController', 'creature_corpse_alive'],
  ['SpiderController', 'creature_spider_cave'],
  ['CruelController', 'creature_crael'],
  ['CortController', 'creature_cort'],
  ['NissController', 'creature_niss'],
  ['GrueController', 'creature_grue'],
  ['ObserverController', 'creature_observer'],
  ['MeatHtonikaController', 'krovoglot'],
]);

export function pointKeys(row, keys) {
  if (!row) return [];
  if (row[0] === 22 || row[0] === 24) return [creatureKeys.get(row[row[0] === 22 ? 7 : 8])];
  if (row[0] === 19) return [row[8]];

  return keys ?? [];
}

export function decorate(node, keys) {
  if (!table?.sprites.length) return;
  const fragment = document.createDocumentFragment();
  for (const key of new Set(keys)) {
    if (!key || !Object.hasOwn(table.keys, key)) continue;
    const src = table.sprites[table.keys[key]];
    if (!src) continue;
    const img = document.createElement('img');
    img.alt = '';
    img.className = 'atlasSprite';
    img.src = 'data:image/webp;base64,' + src;
    fragment.append(img);
    if (fragment.childElementCount === 8) break;
  }

  node.prepend(fragment);
}
