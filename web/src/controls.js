import { locale, translate } from './language.js';
import { $, atlasState } from './ui.js';
import { armorValues } from './mechanics.js';
import { jumpTo } from './markers.js';
import { go } from './route.js';

/**
 * @template {keyof HTMLElementTagNameMap} Tag
 * @param {HTMLElement | DocumentFragment} parent
 * @param {Tag} tag
 * @param {string | number} [text]
 */
export const element = (parent, tag, text = '', className = '') => {
  const el = document.createElement(tag);
  el.textContent = String(text);
  if (className) el.className = className;
  parent.append(el);

  return el;
};

/**
 * @param {HTMLElement} node
 * @param {string} label
 * @param {() => void} action
 */
export const click = (node, label, action, cls = '') => {
  const b = element(node, 'button', label, cls);
  b.onclick = action;

  return b;
};

/**
 * @overload
 * @param {HTMLElement} node
 * @param {string} title
 * @returns {HTMLInputElement}
 */
/**
 * @overload
 * @param {HTMLElement} node
 * @param {string} title
 * @param {'select'} tag
 * @returns {HTMLSelectElement}
 */
/** @param {HTMLElement} node @param {string} title @param {'input'|'select'} [tag] */
export function field(node, title, tag = 'input') {
  const label = element(node, 'label', title);

  return element(label, tag);
}

/** @param {number} n */
export const fmt = (n) => Number(n.toFixed(2)).toLocaleString(locale);

/** @param {number[]} v */
export const range = (v) => v.map(fmt).join(' – ');

/** @param {import('./catalog.js').Equipment['armor'][number]} t */
export const armorLabel = (t) =>
  t.name +
  ' · ' +
  [translate('Light'), translate('Medium'), translate('Heavy')][t.kind] +
  ' · ' +
  fmt(armorValues(t, 1).weight) +
  ' · #' +
  t.id.slice(5);

/**
 * @param {HTMLSelectElement} node
 * @param {readonly (readonly [value: string|number, label: string|number])[]} rows
 * @param {string|number} [current]
 */
export function options(node, rows, current) {
  node.replaceChildren();
  for (const [k, v] of rows) node.add(new Option(String(v), String(k)));
  if (current !== undefined) node.value = String(current);
}

/** @param {number} n @param {number} original @param {HTMLDialogElement} [dialog] */
export function visit(n, original, dialog = $('lab')) {
  dialog.close();
  if (n !== atlasState.tier) {
    $('tier').selectedIndex = n;
    $('tier').onchange?.(new Event('change'));
  }

  go(atlasState.plan?.[n]?.indexOf(original) ?? original);
}

/** @param {import('./catalog.js').Destination} point */
export function visitPoint(point) {
  $('lab').close();
  jumpTo(...point);
}
