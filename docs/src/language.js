import { locales, resolveLocale, translator } from './locales.js';

async function loadPack(code) {
  if (code === 'en') return {};
  const url = new URL('../data/v0.4/' + code + '.json', import.meta.url);
  const response = await fetch(url);
  if (!response.ok) throw new Error('HTTP ' + response.status);

  return response.json();
}

const requested = resolveLocale(new URL(location.href).searchParams.get('lang'));
const pack = await loadPack(requested).catch((error) => {
  console.warn('Unable to load language pack', requested, error);

  return null;
});

export const locale = pack ? requested : 'en';

export const translate = translator(pack ?? {});

export const gameTerms = pack?.gameTerms;

export const markerSymbols = pack?.markerSymbols ?? [];

export const compass = pack?.compass ?? ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

const next = locales[(locales.indexOf(locale) + 1) % locales.length];

export function switchLanguage() {
  const url = new URL(location.href);
  url.searchParams.set('lang', next);
  location.href = url.href;
}

function localizeDocument() {
  document.documentElement.lang = locale;
  document.title = translate(document.title);
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);

  while (walk.nextNode()) {
    const node = walk.currentNode;
    const raw = node.nodeValue.trim();
    if (!raw) continue;
    const key = raw.replace(/\s+/g, ' ');
    const result = translate(key);
    if (result !== key) node.nodeValue = node.nodeValue.replace(raw, () => result);
  }

  for (const el of document.querySelectorAll('[aria-label],[placeholder],[title]')) {
    for (const key of ['aria-label', 'placeholder', 'title']) {
      if (el.hasAttribute(key)) el.setAttribute(key, translate(el.getAttribute(key)));
    }
  }
}

if (locale !== 'en') localizeDocument();
const language = document.getElementById('language');
language.textContent = next.toUpperCase();
language.ariaLabel = new Intl.DisplayNames([next], { type: 'language' }).of(next);
language.lang = next;
