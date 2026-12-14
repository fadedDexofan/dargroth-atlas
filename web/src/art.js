import { emphasize } from './terms.js';

// The optional art edition supplies one local sprite table for all languages.
// Never put live item keys in URLs, the worker cache or persisted profiles.
/**
 * @typedef {{ models?: boolean, world?: boolean, sprites: string[], keys: Record<string, number> }} Art
 * @typedef {{
 *   source: string, state?: string, note?: string, rows: {key: string | null, name: string, count: number}[]
 * }} Inventory
 */
/** @type {Art | null | undefined} */
let table;

/** @param {Art | null} data */
export function installArt(data) {
  table = data;
}

export function bundledModels() {
  return table?.models === true;
}

export function bundledWorld() {
  return bundledModels() && table?.world === true;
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

/**
 * @param {import('./map-layers.js').Row | null | undefined} row
 * @param {(string | null)[] | null} [keys]
 */
export function pointKeys(row, keys) {
  if (!row) return [];
  if (row[0] === 22 || row[0] === 24) return [creatureKeys.get(row[row[0] === 22 ? 7 : 8])];
  if (row[0] === 19) return [row[8]];

  return keys ?? [];
}

/**
 * @param {Element} node
 * @param {Iterable<string | null | undefined>} keys
 */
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

// Keep item rows in place during position updates. Only the leading
// distance changes while the player moves with a container selected.
/** @type {WeakMap<Element, { prefix: HTMLSpanElement, signature: string, text: string }>} */
const descriptions = new WeakMap();

/**
 * @param {Element} node
 * @param {string} text
 * @param {Inventory | null} [stock]
 */
export function describe(node, text, stock, compact = false) {
  const signature = JSON.stringify(stock);
  const last = descriptions.get(node);
  if (last && last.signature === signature && last.prefix.parentNode === node) {
    if (last.text !== text) {
      last.text = text;
      last.prefix.textContent = text;
      emphasize(last.prefix);
    }

    return;
  }

  const prefix = document.createElement('span');
  prefix.textContent = text;
  node.replaceChildren(emphasize(prefix));
  descriptions.set(node, { prefix, signature, text });
  if (!stock) return;

  /**
   * @param {Element} parent
   * @param {string} cls
   */
  function span(parent, cls, label = '') {
    const el = document.createElement('span');
    el.className = cls;
    el.textContent = label;
    parent.append(el);

    return el;
  }

  const list = span(node, 'inventory');
  const label = span(list, 'inventorySource', stock.source);
  if (stock.state) {
    label.append(' · ');
    span(list, 'inventoryState', stock.state);

    return;
  }

  span(label, 'inventoryDot', ' · ').ariaHidden = 'true';
  const rows = span(list, 'inventoryRows');
  rows.setAttribute('role', 'list');
  rows.ariaLabel = stock.source;
  for (const { key, name, count } of stock.rows) {
    const row = span(rows, 'inventoryItem');
    row.setAttribute('role', 'listitem');
    if (!compact) decorate(row, [key]);
    span(row, 'itemName', name);
    if (count > 1) {
      const qty = document.createElement('strong');
      qty.textContent = ' ×' + count;
      row.append(qty);
    }
  }

  if (stock.note && !compact) span(list, 'inventoryNote', stock.note);
}
