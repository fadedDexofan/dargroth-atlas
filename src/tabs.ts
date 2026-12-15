import { entry } from './entry.js';
// Only the selected tab belongs to the normal Tab order. The same panel is
// repopulated on each activation, including switches from inside the panel.
export function initTabs(list: HTMLElement, panel: HTMLElement) {
  const tabs = Array.from(list.querySelectorAll('button'));
  tabs.forEach((tab, index) => {
    tab.id = list.id + '-' + index;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', panel.id);
  });

  list.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing) return;
    if (!(event.target instanceof HTMLButtonElement)) return;
    const visible = tabs.filter((tab) => !tab.hidden && !tab.disabled);
    const index = visible.indexOf(event.target);
    if (index === -1) return;
    const count = visible.length;
    let next;
    switch (event.key) {
      case 'ArrowLeft':
        next = (index + count - 1) % count;
        break;
      case 'ArrowRight':
        next = (index + 1) % count;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = count - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    const target = entry(visible, next);
    target.focus();
    target.click();
  });

  return (index: number | null) => {
    if (index === null) {
      panel.removeAttribute('role');
      panel.removeAttribute('aria-labelledby');
      panel.removeAttribute('tabindex');
      return;
    }
    const current = entry(tabs, index);
    tabs.forEach((tab) => {
      tab.tabIndex = tab === current ? 0 : -1;
      tab.setAttribute('aria-selected', String(tab === current));
    });
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', current.id);
    panel.tabIndex = 0;
    if (panel.contains(document.activeElement)) current.focus({ preventScroll: true });
    current.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
}
