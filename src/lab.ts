import { entry } from './entry.js';
import { initTabs } from './tabs.js';
import { translate } from './language.js';
import { $, atlasState, planClass } from './ui.js';
import { click } from './controls.js';
import { profilePage } from './builds.js';
import { buildPage } from './calculator.js';
import { gearPage, indexPage } from './items.js';
import { storyPage } from './walkthrough.js';

type ItemView = { category: string; query: string; missingOnly: boolean };

export type LabActions = {
  openPage: (n: number, selected?: string | null, resume?: ItemView) => void;
  refresh: () => void;
  selected: string | null;
  items: ItemView;
};

let refreshLab: ((returning?: boolean) => void) | null | void = null;
const pages = [buildPage, profilePage, indexPage, storyPage, gearPage];

export function initLab() {
  // Keep catalog filters while comparing a selection with the list or calculator.
  // A new visit starts a new search and writes nothing to the profile.
  const newSearch = () => ({ category: 'armor', query: '', missingOnly: false });
  let items = newSearch();
  let renderedPage: (typeof pages)[number] | undefined;
  function openPage(n: number, selected: string | null = null, resume?: ItemView) {
    const page = entry(pages, n);
    if (!$('lab').open) {
      // Reuse the catalog only while the original search is still on screen.
      // Other tabs share its filters but replace all of its cards.
      if (
        resume &&
        page === indexPage &&
        renderedPage === page &&
        resume.category === items.category &&
        resume.query === items.query &&
        resume.missingOnly === items.missingOnly
      ) {
        $('lab').showModal();
        refreshLab?.(true);
        return;
      }
      items = resume ? { ...resume } : newSearch();
      $('lab').showModal();
    }
    refreshLab = null;
    renderedPage = page;
    selectTab(n);
    $('labHelp').dataset.help = page === storyPage ? 'guide' : page === profilePage ? 'runs' : 'items';
    const root = $('labBody');
    root.replaceChildren();
    root.scrollTop = 0;
    refreshLab = page(root, { openPage, refresh: () => openPage(n), selected, items });
    // A static marker can lead back to the list while Live waits for the
    // hero. Reopen the waiting tab once, without resetting filters or
    // rebuilding an active calculator on every position update.
    if (refreshLab === undefined && !planClass()) {
      refreshLab = () => {
        if (planClass()) openPage(n);
      };
    }
  }

  [
    translate('Calculator'),
    translate('My builds'),
    translate('Items'),
    translate('Walkthrough'),
    translate('Item list'),
  ].forEach((t, i) => {
    const button = click($('labTabs'), t, () => {
      if (button.getAttribute('aria-selected') !== 'true') openPage(i);
    });
  });
  const selectTab = initTabs($('labTabs'), $('labBody'));
  window.addEventListener('story-open', (e) => {
    if (e instanceof CustomEvent && typeof e.detail === 'string') openPage(3, e.detail);
  });
  // Let the nested dialog restore focus before an inventory refresh replaces its opener.
  function refreshVisiblePage() {
    if ($('lab').open && !$('itemPlaces').open) refreshLab?.();
  }
  window.addEventListener('live-update', refreshVisiblePage);
  $('itemPlaces').addEventListener('close', refreshVisiblePage);
  $('walkthrough').onclick = () =>
    openPage(3, atlasState.tier + '_' + (atlasState.plan?.[atlasState.tier]?.[atlasState.step] ?? atlasState.step));
  $('labButton').onclick = () => openPage(0);
  $('labClose').onclick = () => $('lab').close();
}
