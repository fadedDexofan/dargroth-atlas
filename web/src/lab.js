import { translate } from './language.js';
import { $, atlasState } from './ui.js';
import { click } from './controls.js';
import { profilePage } from './builds.js';
import { buildPage } from './calculator.js';
import { gearPage, indexPage } from './items.js';
import { storyPage } from './walkthrough.js';

/**
 * @typedef {{openPage:(n:number, selected?:string|null)=>void, refresh:()=>void, selected:string|null}} LabActions
 * @type {(() => void) | null | void}
 */
let refreshLab = null;
const pages = [buildPage, profilePage, indexPage, storyPage, gearPage];

/** @param {number} n @param {string|null} [selected] */
function openPage(n, selected = null) {
  refreshLab = null;
  if (!$('lab').open) $('lab').showModal();
  Array.from($('labTabs').children).forEach((x, i) => x.classList.toggle('on', n === i));
  $('labTabs').children[n].scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const root = $('labBody');
  root.replaceChildren();
  root.scrollTop = 0;
  refreshLab = pages[n](root, { openPage, refresh: () => openPage(n), selected });
}

export function initLab() {
  [
    translate('Calculator'),
    translate('My builds'),
    translate('Items'),
    translate('Walkthrough'),
    translate('Item list'),
  ].forEach((t, i) => click($('labTabs'), t, () => openPage(i)));
  window.addEventListener('story-open', (e) => {
    if (e instanceof CustomEvent && typeof e.detail === 'string') openPage(3, e.detail);
  });
  window.addEventListener('live-update', () => {
    if ($('lab').open) refreshLab?.();
  });
  $('walkthrough').onclick = () =>
    openPage(
      3,
      atlasState.tier +
        '_' +
        (atlasState.plan?.[atlasState.tier]?.[atlasState.step] ?? atlasState.step),
    );
  $('labButton').onclick = () => openPage(0);
  $('labClose').onclick = () => $('lab').close();
}
