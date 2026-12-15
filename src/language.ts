import type { englishTerms } from './terms.js';
import { locales, resolveLocale, translator } from './locales.js';

type LanguagePack = Record<string, unknown> & {
  gameTerms?: typeof englishTerms;
  compass?: string[];
  markerSymbols?: string[];
};

async function loadPack(code: string): Promise<LanguagePack> {
  if (code === 'en') return {};
  // The mod also serves its connection prompt at / when no local map is installed.
  const prefix = document.getElementById('connectionControls') ? 'connect-' : '';
  const url = new URL('../data/v0.4/' + prefix + code + '.json', import.meta.url);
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

const next = locales[locales.indexOf(locale) + 1] ?? locales[0];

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
    const value = node.nodeValue;
    const raw = value?.trim();
    if (!value || !raw) continue;
    const key = raw.replace(/\s+/g, ' ');
    const result = translate(key);
    if (result !== key) node.nodeValue = value.replace(raw, () => result);
  }

  for (const el of document.querySelectorAll('[aria-label],[placeholder],[title]')) {
    for (const key of ['aria-label', 'placeholder', 'title']) {
      const value = el.getAttribute(key);
      if (value !== null) el.setAttribute(key, translate(value));
    }
  }
}

if (locale !== 'en') localizeDocument();
const language = document.getElementById('language');
if (!language) throw Error('Missing language switch');
language.textContent = next.toUpperCase();
language.ariaLabel = new Intl.DisplayNames([next], { type: 'language' }).of(next) ?? next;
language.lang = next;
