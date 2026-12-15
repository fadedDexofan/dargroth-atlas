import type { LabActions } from './lab.js';
import type { Plan } from './profiles.js';
import { translate } from './language.js';
import { planClass, className } from './ui.js';
import { guideData } from './catalog.js';
import { snapshot, usePlan, shelf, updateShelf, backup, restore } from './profiles.js';
import { element, click } from './controls.js';

export function saveNamed(plan: Plan | null, refresh: () => void) {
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

export function profilePage(root: HTMLElement, { refresh }: LabActions) {
  const top = element(root, 'div', '', 'labRow');
  const list = shelf();
  element(top, 'h3', translate('Saved builds'));
  if (planClass())
    click(
      top,
      translate('Save current build'),
      () =>
        saveNamed(snapshot(), () => {
          refresh();
          root.querySelector<HTMLButtonElement>('.savedBuild:last-of-type button')?.focus();
        }),
      'primary',
    );
  if (!list.length)
    element(
      root,
      'p',
      planClass()
        ? translate('Save a build to compare it with your next one in Calculator.')
        : translate('Load a hero first.'),
      'faint',
    );
  for (const [i, e] of list.entries()) {
    const row = element(root, 'div', '', 'subCard labRow savedBuild');
    const title = element(row, 'div', '', 'grow');
    element(title, 'b', e.name);
    const goals = e.plan.goals.map((id) => guideData.traits.find((t) => t.id === id)?.name);
    element(title, 'div', [className(e.plan.class), goals.join(' / ')].filter(Boolean).join(' · '));
    click(row, translate('Apply'), () => {
      if (usePlan(e.plan)) refresh();
    });
    click(
      row,
      translate('Delete'),
      () => {
        if (confirm(translate('Delete this build?'))) {
          const remainingBuilds = list.filter((_, index) => index !== i);
          if (!updateShelf(remainingBuilds)) return alert(translate('Browser storage unavailable.'));
          refresh();
          const remaining = root.querySelectorAll<HTMLButtonElement>('.savedBuild .danger');
          (remaining[i] ?? remaining[i - 1] ?? root.querySelector<HTMLButtonElement>('button'))?.focus();
        }
      },
      'danger',
    );
  }

  const backups = element(root, 'section', '', 'backups');
  element(backups, 'h3', translate('Backups'));
  element(
    backups,
    'p',
    translate(
      'A backup includes plans, notes, counters, trails and checklists for all profiles at this address. Game saves stay separate. To send just a build to a friend, use Share.',
    ),
    'faint',
  );
  const actions = element(backups, 'div', '', 'labRow');
  const file = element(backups, 'input');
  file.type = 'file';
  file.hidden = true;
  file.accept = '.json';
  click(actions, translate('Download backup'), () => {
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
  click(actions, translate('Restore backup'), () => file.click());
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
}
