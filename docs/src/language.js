export const english = new URLSearchParams(location.search).get('lang') === 'en';
export const lang = english ? 1 : 0;
const strings = english
  ? await fetch(new URL('../data/v0.4/en.json', import.meta.url)).then((r) => r.json())
  : {};
export const translate = (text) => (english && Object.hasOwn(strings, text) ? strings[text] : text);
if (english) {
  document.documentElement.lang = 'en';
  const walk = document.createTreeWalker(document, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const node = walk.currentNode,
      key = node.nodeValue.trim().replace(/\s+/g, ' ');
    if (Object.hasOwn(strings, key))
      node.nodeValue = node.nodeValue.replace(node.nodeValue.trim(), strings[key]);
  }
  for (const el of document.querySelectorAll('[aria-label],[placeholder],[title]')) {
    for (const key of ['aria-label', 'placeholder', 'title'])
      if (el.hasAttribute(key)) el.setAttribute(key, translate(el.getAttribute(key)));
  }
  document.getElementById('language').textContent = 'RU';
  document.getElementById('language').ariaLabel = 'Русский';
}
