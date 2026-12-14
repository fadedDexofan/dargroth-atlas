import { translate } from './language.js';
import { planClass, className } from './ui.js';
import { guideData } from './catalog.js';
import { snapshot, usePlan, shelf, updateShelf, backup, restore } from './profiles.js';
import { element, click } from './controls.js';

/**
 * @param {ReturnType<typeof snapshot>} plan
 * @param {() => void} refresh
 */
export function saveNamed(plan, refresh) {
  if (!plan) return;
  const name = prompt(translate('Build name'), className(plan.class) + ' ' + (shelf().length + 1))
    ?.trim()
    .slice(0, 64);
  if (!name) return;
  const list = shelf();
  list.push({ name, plan });
  if (!updateShelf(list)) return alert(translate('Browser storage full.'));
  refresh();
}

/**
 * @param {HTMLElement} root
 * @param {{refresh: () => void}} actions
 */
export function profilePage(root, { refresh }) {
  const top = element(root, 'div', '', 'labRow');
  if (planClass())
    click(top, translate('Save current build'), () => saveNamed(snapshot(), refresh), 'primary');
  const file = element(root, 'input');
  file.type = 'file';
  file.hidden = true;
  file.accept = '.json';
  click(top, translate('Download backup'), () => {
    let fileData;
    try {
      fileData = backup();
      if (!fileData.entries.length) return alert(translate('No entries yet'));
    } catch {
      return alert(translate('Could not create a backup. Check browser storage.'));
    }

    const link = document.createElement('a');
    link.download = 'Dargroth-private.json';
    link.href = URL.createObjectURL(new Blob([JSON.stringify(fileData)], { type: 'application/json' }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  });
  click(top, translate('Restore backup'), () => file.click());
  file.onchange = async () => {
    const f = file.files?.[0];
    file.value = '';
    if (!f) return;
    try {
      if (f.size > 30e6) throw Error();
      restore(JSON.parse(await f.text()));
    } catch {
      alert(translate('Could not restore. Check the file and available storage.'));
    }
  };

  element(
    root,
    'p',
    translate(
      'A backup includes plans, notes, counters, trails and checklists for all profiles at this address. Game saves stay separate. To send just a build to a friend, use Share.',
    ),
    'faint',
  );
  const list = shelf();
  for (const [i, e] of list.entries()) {
    const row = element(root, 'div', '', 'subCard labRow');
    const title = element(row, 'div', '', 'grow');
    element(title, 'b', e.name);
    /** @type {string[]} */
    const ids = e.plan.goals;
    const goals = ids.map((id) => guideData.traits.find((t) => t.id === id)?.name);
    element(title, 'div', [className(e.plan.class), goals.join(' / ')].filter(Boolean).join(' · '));
    click(row, translate('Apply'), () => {
      if (usePlan(e.plan)) refresh();
    });
    click(row, translate('Delete'), () => {
      if (confirm(translate('Delete this build?'))) {
        list.splice(i, 1);
        if (!updateShelf(list)) return alert(translate('Browser storage unavailable.'));
        refresh();
      }
    });
  }
}
