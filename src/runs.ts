import { $, atlasState, planClass } from './ui.js';
import { translate } from './language.js';
import { prefix } from './storage.js';

const activeKey = (cls: string) => prefix + 'atlas.active.' + cls;

const keyFor = (id: string) => prefix + 'sid-live04.' + id + '.';

const defaultId = (cls: string) => 'plan-' + cls;

export const namedRun = /^plan-(Warrior|Thief|BlackSmith|Hunter)-[a-f0-9]{24}$/;

export const validName = (s: unknown): s is string => typeof s === 'string' && s.length <= 42 && !!s.trim();
const error = () => alert(translate('Browser storage unavailable.'));
const nameHint = () => translate('Enter a run name of up to 42 characters.');

const duplicateHint = () => translate('A run with this name already exists for this class. Choose another name.');

function nameKey(name: string) {
  return name.trim().replace(/\s+/g, ' ').normalize('NFC').toLowerCase();
}

// Runs restored from backup and builds saved at different times may share
// a name. Number them for display only, preserving original names and IDs.
export function namedRows<T extends { name: string }>(runs: T[]) {
  const counts = new Map<string, number>();
  const positions = new Map<string, number>();
  for (const { name } of runs) {
    const key = nameKey(name);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return runs.map((row) => {
    const { name } = row;
    const key = nameKey(name);
    let position = (positions.get(key) ?? 0) + 1;
    while (counts.has(key + ' · ' + position)) position++;
    positions.set(key, position);
    const label = (counts.get(key) ?? 0) > 1 ? name + ' · ' + position : name;
    return { row, label };
  });
}

function classRuns(cls: string) {
  const base = defaultId(cls);
  const start = keyFor(base).slice(0, -1) + '-';
  const runs = Object.keys(localStorage)
    .filter((k) => k.startsWith(start) && k.endsWith('.name'))
    .map((k) => k.slice((prefix + 'sid-live04.').length, -5))
    .filter((id) => namedRun.test(id))
    .map((id) => ({ id, name: runName(id) }))
    .filter(({ name }) => validName(name))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return [{ id: base, name: translate('Default') }, ...runs];
}

function nameTaken(cls: string, name: string, except?: string) {
  const key = nameKey(name);
  return classRuns(cls).some((run) => run.id !== except && nameKey(run.name) === key);
}

export function activeRun(cls: string) {
  try {
    const id: unknown = JSON.parse(localStorage.getItem(activeKey(cls)) ?? 'null');
    if (typeof id === 'string' && namedRun.exec(id)?.[1] === cls && validName(runName(id))) return id;
  } catch {}

  return defaultId(cls);
}

export function runName(id: string) {
  const raw = localStorage.getItem(keyFor(id) + 'name');
  if (raw === null) return '';
  try {
    const name: unknown = JSON.parse(raw);
    return typeof name === 'string' ? name : '';
  } catch {
    // Ignore one damaged name without hiding other runs or rewriting storage.
    return '';
  }
}

export function showRun() {
  const id = atlasState.profile;
  const name = namedRun.test(id) ? runName(id) : translate('Runs');
  const label = $('runButton').querySelector('span');
  if (label) label.textContent = name;
  const title = translate('Runs') + ' · ' + (namedRun.test(id) ? name : translate('Default'));
  $('runButton').title = title;
  $('runButton').ariaLabel = title;
}

function button(row: HTMLElement, text: string, fn: () => void) {
  const btn = document.createElement('button');
  btn.textContent = text;
  btn.onclick = fn;
  row.append(btn);

  return btn;
}

function render(choose: (id: string) => boolean) {
  const cls = planClass();
  if (!cls) return;
  const base = defaultId(cls);
  const list = $('runList');
  list.replaceChildren();
  for (const {
    row: { id, name },
    label,
  } of namedRows(classRuns(cls))) {
    const row = document.createElement('div');
    row.className = 'line';
    const selected = atlasState.profile === id;
    const btn = button(row, label, () => choose(id));
    if (selected) {
      btn.ariaCurrent = 'true';
      const check = document.createElement('span');
      check.ariaHidden = 'true';
      check.textContent = '✓\u00a0';
      btn.prepend(check);
    }
    btn.dataset.run = id;
    if (id !== base) {
      const rename = button(row, translate('Rename'), () => {
        const value = prompt(translate('Run name'), name)?.trim();
        if (value === undefined || value === name) return;
        if (!validName(value)) return alert(nameHint());
        try {
          if (nameTaken(cls, value, id)) return alert(duplicateHint());
          localStorage.setItem(keyFor(id) + 'name', JSON.stringify(value));
          if (selected) showRun();
          $('runName').setCustomValidity('');
          render(choose);
          list.querySelector<HTMLButtonElement>('[data-run="' + id + '"] + button')?.focus();
        } catch {
          error();
        }
      });
      const remove = button(row, translate('Delete'), () => {
        if (!confirm(translate('Delete this run and all its progress?') + '\n' + label)) return;
        try {
          // Persist the fallback before removing any part of the active run.
          if (selected && !choose(base)) return;
          for (const k of Object.keys(localStorage)) if (k.startsWith(keyFor(id))) localStorage.removeItem(k);
          if (!selected) {
            const neighbor = (row.nextElementSibling ?? row.previousElementSibling)?.querySelector('button')?.dataset
              .run;
            $('runName').setCustomValidity('');
            render(choose);
            list.querySelector<HTMLButtonElement>('[data-run="' + neighbor + '"]')?.focus();
          }
        } catch {
          error();
        }
      });
      remove.className = 'danger';
      rename.ariaLabel = translate('Rename') + ' · ' + label;
      remove.ariaLabel = translate('Delete') + ' · ' + label;
    }

    list.append(row);
  }
}

export function initRuns(
  selectClass: () => void,
  createRun: (cls: string, id: string, name: string, copy: boolean) => boolean,
) {
  function choose(id: string) {
    const cls = planClass();
    if (!cls) return false;
    try {
      localStorage.setItem(activeKey(cls), JSON.stringify(id));
    } catch {
      error();
      return false;
    }

    selectClass();
    $('runs').close();
    return true;
  }

  $('runButton').onclick = () => {
    try {
      render(choose);
    } catch {
      return error();
    }

    $('createRun').reset();
    $('runName').setCustomValidity('');
    $('runs').showModal();
    $('runs').querySelector('.dialogBody')?.scrollTo(0, 0);
  };

  $('closeRuns').onclick = () => $('runs').close();
  $('runName').oninput = () => $('runName').setCustomValidity('');
  $('createRun').onsubmit = (e: SubmitEvent) => {
    e.preventDefault();
    const name = $('runName').value.trim();
    if (!validName(name)) {
      $('runName').setCustomValidity(nameHint());
      $('runName').reportValidity();
      return;
    }
    const cls = planClass();
    if (!cls) return;
    try {
      if (nameTaken(cls, name)) {
        $('runName').setCustomValidity(duplicateHint());
        $('runName').reportValidity();
        return;
      }
    } catch {
      return error();
    }
    const id =
      defaultId(cls) +
      '-' +
      Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
    if (!createRun(cls, id, name, $('copyBuild').checked)) return;
    selectClass();
    $('runs').close();
  };
}
