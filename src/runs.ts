import type { Plan } from './profiles.js';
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

export function activeRun(cls: string) {
  try {
    const id: unknown = JSON.parse(localStorage.getItem(activeKey(cls)) ?? 'null');
    if (typeof id === 'string' && namedRun.exec(id)?.[1] === cls && validName(runName(id))) return id;
  } catch {}

  return defaultId(cls);
}

export function runName(id: string) {
  const name: unknown = JSON.parse(localStorage.getItem(keyFor(id) + 'name') ?? 'null');

  return typeof name === 'string' ? name : '';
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
  const keys = Object.keys(localStorage);
  const ids = keys
    .filter((k) => k.startsWith(keyFor(base).slice(0, -1) + '-') && k.endsWith('.name'))
    .map((k) => k.slice((prefix + 'sid-live04.').length, -5))
    .filter((id) => namedRun.test(id))
    .sort();
  for (const id of [base, ...ids]) {
    let name = id === base ? translate('Default') : runName(id);
    const row = document.createElement('div');
    row.className = 'line';
    const selected = atlasState.profile === id;
    const btn = button(row, (selected ? '✓ ' : '') + name, () => choose(id));
    if (selected) btn.ariaCurrent = 'true';
    btn.dataset.run = id;
    if (id !== base) {
      const rename = button(row, translate('Rename'), () => {
        const value = prompt(translate('Run name'), name)?.trim();
        if (value === undefined) return;
        if (!validName(value)) return alert(nameHint());
        try {
          localStorage.setItem(keyFor(id) + 'name', JSON.stringify(value));
          name = value;
          btn.textContent = (selected ? '✓ ' : '') + name;
          labelActions();
          if (selected) showRun();
        } catch {
          error();
        }
      });
      const remove = button(row, translate('Delete'), () => {
        if (!confirm(translate('Delete this run and all its progress?') + '\n' + name)) return;
        try {
          // Persist the fallback before removing any part of the active run.
          if (selected && !choose(base)) return;
          for (const k of Object.keys(localStorage)) if (k.startsWith(keyFor(id))) localStorage.removeItem(k);
          const neighbor = row.nextElementSibling ?? row.previousElementSibling;
          row.remove();
          if (!selected) neighbor?.querySelector('button')?.focus();
        } catch {
          error();
        }
      });
      remove.className = 'danger';
      function labelActions() {
        rename.ariaLabel = translate('Rename') + ' · ' + name;
        remove.ariaLabel = translate('Delete') + ' · ' + name;
      }
      labelActions();
    }

    list.append(row);
  }
}

export function initRuns(selectClass: () => void, snapshot: () => Plan | null, writePlan: (plan: Plan) => void) {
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

    $('runOffline').textContent = $('offlineStatus').textContent;
    $('createRun').reset();
    $('runName').setCustomValidity('');
    $('copyBuild').checked = false;
    $('runs').showModal();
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
    const id =
      defaultId(cls) +
      '-' +
      Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
    const template = $('copyBuild').checked ? snapshot() : null;
    try {
      localStorage.setItem(keyFor(id) + 'name', JSON.stringify(name));
    } catch {
      return error();
    }

    if (!choose(id)) {
      // The name is the only key written before activation.
      try {
        localStorage.removeItem(keyFor(id) + 'name');
      } catch {
        error();
      }
      return;
    }
    if (template && atlasState.profile === id) writePlan(template);
  };
}
