import type { LabActions } from './lab.js';
import type { Plan } from './profiles.js';
import { namedRows } from './runs.js';
import { webLive } from './bridge.js';
import { translate } from './language.js';
import { planClass, className } from './ui.js';
import { guideData } from './catalog.js';
import { snapshot, usePlan, shelfState, editableShelf, updateShelf, backup, restore } from './profiles.js';
import { element, click } from './controls.js';

function buildsToEdit() {
  const list = editableShelf();
  if (!list)
    alert(
      translate(
        'Could not read all builds. Nothing changed. In My builds, download a copy of the remaining data or restore an earlier backup.',
      ),
    );
  return list;
}

export function saveNamed(plan: Plan | null, refresh: () => void) {
  if (!plan) return;
  const current = buildsToEdit();
  if (!current) return;
  const name = prompt(translate('Build name'), className(plan.class) + ' ' + (current.length + 1))
    ?.trim()
    .slice(0, 64);
  if (!name) return;
  const list = buildsToEdit();
  if (!list) return;
  list.push({ name, plan });
  if (!updateShelf(list)) return alert(translate('Browser storage full.'));
  refresh();
}

export function backupForDownload() {
  let partial = false;
  try {
    const data = backup(() => {
      partial = true;
    });
    if (!data.entries.length)
      return alert(
        partial
          ? translate('No readable entries. Restore an earlier backup if you have one.')
          : translate('No entries yet'),
      );
    if (partial && !confirm(translate('Some entries could not be read. Download a backup of the rest?'))) return;
    return data;
  } catch {
    return alert(translate('Could not create a backup. Check browser storage.'));
  }
}

export function downloadBackup() {
  const fileData = backupForDownload();
  if (!fileData) return;

  const link = document.createElement('a');
  link.download = 'Dargroth-private.json';
  link.href = URL.createObjectURL(new Blob([JSON.stringify(fileData)], { type: 'application/json' }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}

export function profilePage(root: HTMLElement, { openPage, refresh }: LabActions) {
  const top = element(root, 'div', '', 'labRow');
  const { list, complete } = shelfState();
  element(top, 'h3', translate('Saved builds'));
  if (complete && planClass())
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
  if (!complete)
    element(
      root,
      'p',
      list.length
        ? translate(
            'Some builds could not be read. To save or delete builds again, restore an earlier backup or download and restore a copy of the remaining data.',
          )
        : translate(
            'Could not read your saved builds. Check browser storage or restore an earlier backup that includes them.',
          ),
    ).setAttribute('role', 'status');
  else if (!list.length)
    element(
      root,
      'p',
      planClass()
        ? translate('Save a build to compare it with your next one in Calculator.')
        : translate('Load a hero first.'),
      'faint',
    );
  for (const [i, { row: e, label }] of namedRows(list).entries()) {
    const row = element(root, 'div', '', 'subCard labRow savedBuild');
    const title = element(row, 'div', '', 'grow');
    element(title, 'b', label);
    const goals = e.plan.goals.map((id) => guideData.traits.find((t) => t.id === id)?.name);
    element(title, 'div', [className(e.plan.class), goals.join(' / ')].filter(Boolean).join(' · '));
    const apply = click(row, translate('Apply'), () => {
      if (usePlan(e.plan, label)) openPage(0);
    });
    apply.ariaLabel = translate('Apply') + ' · ' + label;
    if (!complete) continue;
    const remove = click(
      row,
      translate('Delete'),
      () => {
        if (confirm(translate('Delete this build?') + '\n' + label)) {
          // A second map tab may have edited the list while this dialog was open.
          const current = buildsToEdit();
          if (!current) return;
          if (JSON.stringify(current[i]) !== JSON.stringify(e)) {
            alert(translate('The list changed in another tab. Check the updated list before deleting a build.'));
          } else {
            current.splice(i, 1);
            if (!updateShelf(current)) return alert(translate('Browser storage unavailable.'));
          }
          refresh();
          const remaining = root.querySelectorAll<HTMLButtonElement>('.savedBuild .danger');
          (remaining[i] ?? remaining[remaining.length - 1] ?? root.querySelector<HTMLButtonElement>('button'))?.focus();
        }
      },
      'danger',
    );
    remove.ariaLabel = translate('Delete') + ' · ' + label;
  }

  const backups = element(root, 'section', '', 'backups');
  element(backups, 'h3', translate('Backups'));
  element(
    backups,
    'p',
    webLive
      ? translate(
          'This backup covers only this Live tab. Download it before closing the tab or reconnecting. It includes notes and trails for every hero here. Use Share to send just a build.',
        )
      : translate(
          'This backup covers all profiles saved at this address in this browser. Each connected Live tab has its own backup. Game saves stay separate. Use Share to send just a build.',
        ),
    'faint',
  );
  const actions = element(backups, 'div', '', 'labRow');
  const file = element(backups, 'input');
  file.type = 'file';
  file.hidden = true;
  file.accept = '.json';
  click(actions, translate('Download backup'), downloadBackup);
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
