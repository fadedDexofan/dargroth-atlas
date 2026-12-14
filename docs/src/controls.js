import { locale, translate } from './language.js';
import { $, atlasState } from './ui.js';
import { armorValues } from './mechanics.js';
import { jumpTo } from './markers.js';
import { go } from './route.js';

export const element = (parent, tag, text = '', className = '') => {
  const el = document.createElement(tag);
  el.textContent = text;
  el.className = className;
  parent.append(el);

  return el;
};

export const click = (node, label, action, cls = '') => {
  const b = element(node, 'button', label, cls);
  b.onclick = action;

  return b;
};

export const field = (node, title, tag = 'input') => {
  const label = element(node, 'label', title);

  return element(label, tag);
};

export const fmt = (n) => Number(n.toFixed(2)).toLocaleString(locale);

export const range = (v) => v.map(fmt).join(' – ');

export const armorLabel = (t) =>
  t.name +
  ' · ' +
  [translate('Light'), translate('Medium'), translate('Heavy')][t.kind] +
  ' · ' +
  fmt(armorValues(t, 1).weight) +
  ' · #' +
  t.id.slice(5);

export function options(node, rows, current) {
  for (const [k, v] of rows) node.add(new Option(v, k));
  node.value = current;
}

export function visit(n, original, dialog = $('lab')) {
  dialog.close();
  if (n !== atlasState.tier) {
    $('tier').selectedIndex = n;
    $('tier').onchange();
  }

  go(atlasState.plan?.[n]?.indexOf(original) ?? original);
}

export function visitPoint(point) {
  $('lab').close();
  jumpTo(...point);
}
