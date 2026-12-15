import type { Place } from './places.js';
import type { Equipment, Destination } from './catalog.js';
import { locale, translate } from './language.js';
import { $, atlasState, info } from './ui.js';
import { armorValues } from './mechanics.js';
import { jumpTo, type PointAction } from './markers.js';
import { go } from './route.js';

export const element = <Tag extends keyof HTMLElementTagNameMap>(
  parent: HTMLElement | DocumentFragment,
  tag: Tag,
  text: string | number = '',
  className = '',
) => {
  const el = document.createElement(tag);
  el.textContent = String(text);
  if (className) el.className = className;
  parent.append(el);

  return el;
};

export function saveFeedback(parent: HTMLElement) {
  const warning = element(parent, 'div', '', 'saveWarning');
  warning.setAttribute('role', 'alert');
  return (saved: boolean) => {
    warning.textContent = saved
      ? ''
      : translate('Could not save this change. Check your browser storage settings or free up space.');
    return saved;
  };
}

export const click = (node: HTMLElement, label: string, action: (event: MouseEvent) => void, cls = '') => {
  const b = element(node, 'button', label, cls);
  b.onclick = action;

  return b;
};
export function field(node: HTMLElement, title: string): HTMLInputElement;
export function field(node: HTMLElement, title: string, tag: 'select'): HTMLSelectElement;
export function field(node: HTMLElement, title: string, tag: 'input' | 'select' = 'input') {
  const label = element(node, 'label', title);

  return element(label, tag);
}

export const fmt = (n: number) => Number(n.toFixed(2)).toLocaleString(locale);

export const range = (v: number[]) => v.map(fmt).join(' – ');

export const armorDetails = (t: Equipment['armor'][number], weight: number) =>
  [translate('Light'), translate('Medium'), translate('Heavy')][t.kind] +
  ' · ' +
  translate('Weight') +
  ' ' +
  fmt(weight) +
  ' · #' +
  t.id.slice(5);

export const armorLabel = (t: Equipment['armor'][number]) => t.name + ' · ' + armorDetails(t, armorValues(t, 1).weight);

export function options(
  node: HTMLSelectElement,
  rows: readonly (readonly [value: string | number, label: string | number])[],
  current?: string | number,
) {
  node.replaceChildren();
  for (const [k, v] of rows) node.add(new Option(String(v), String(k)));
  if (current !== undefined) node.value = String(current);
}

export function visit(n: number, original: number, dialog: HTMLDialogElement = $('lab')) {
  dialog.close();
  if (n !== atlasState.tier) {
    $('tier').selectedIndex = n;
    $('tier').onchange?.(new Event('change'));
  }

  go(atlasState.plan?.[n]?.indexOf(original) ?? original);
}

export function visitPlace({ tier, x, z, step, name }: Place, dialog: HTMLDialogElement) {
  if (step !== null) return visit(tier, step, dialog);
  dialog.close();
  jumpTo(tier, x, z);
  atlasState.beacon = [tier, x, z, name];
}

export function visitPoint(
  point: Destination,
  event: MouseEvent,
  dialog: HTMLDialogElement = $('lab'),
  opener: HTMLElement = $('labButton'),
  action?: PointAction,
) {
  dialog.close();
  jumpTo(...point, false, { opener, action });
  const heading = info.querySelector('h3');
  if (event.detail || info.hidden || !heading) return;
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
}
