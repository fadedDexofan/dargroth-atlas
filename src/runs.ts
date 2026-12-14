import { $, atlasState, planClass } from './ui.js';
import { translate } from './language.js';
import { prefix } from './storage.js';

const activeKey = (cls: string) => prefix + 'atlas.active.' + cls;

const keyFor = (id: string) => prefix + 'sid-live04.' + id + '.';

const defaultId = (cls: string) => 'plan-' + cls;

export const namedRun = /^plan-(Warrior|Thief|BlackSmith|Hunter)-[a-f0-9]{24}$/;

export const validName = (s: unknown): s is string =>
  typeof s === 'string' && s.length <= 42 && !!s.trim();
const error = () => alert(translate('Browser storage unavailable.'));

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
  $('runButton').title = translate('Runs') + ' · ' + (namedRun.test(id) ? name : translate('Default'));
}

function button(row: HTMLElement, text: string, fn: () => void) {
  const btn = document.createElement('button');
  btn.textContent = text;
  btn.onclick = fn;
  row.append(btn);

  return btn;
}

function render(choose: (id: string) => void) {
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
    const name = id === base ? translate('Default') : runName(id);
    const row = document.createElement('div');
    row.className = 'line';
    const selected = atlasState.profile === id;
    const btn = button(row, (selected ? '✓ ' : '') + name, () => choose(id));
    btn.classList.toggle('on', selected);
    btn.dataset.run = id;
    if (id !== base) {
      button(row, translate('Rename'), () => {
        const value = prompt(translate('Run name'), name)?.trim();
        if (!validName(value)) return;
        try {
          localStorage.setItem(keyFor(id) + 'name', JSON.stringify(value));
          render(choose);
          showRun();
        } catch {
          error();
        }
      });
      button(row, translate('Delete'), () => {
        if (!confirm(translate('Delete this run and all its progress?') + '\n' + name)) return;
        for (const k of Object.keys(localStorage))
          if (k.startsWith(keyFor(id))) localStorage.removeItem(k);
        if (selected) choose(base);
        else render(choose);
      });
    }

    list.append(row);
  }
}

export function initRuns(
  selectClass: () => void,
  snapshot: () => import('./profiles.js').Plan | null,
  writePlan: (plan: import('./profiles.js').Plan) => void,
) {
  function choose(id: string) {
    const cls = planClass();
    if (!cls) return;
    try {
      localStorage.setItem(activeKey(cls), JSON.stringify(id));
    } catch {
      return error();
    }

    selectClass();
    $('runs').close();
  }

  $('runButton').onclick = () => {
    try {
      render(choose);
    } catch {
      return error();
    }

    $('runOffline').textContent = $('offlineStatus').textContent;
    $('createRun').reset();
    $('copyBuild').checked = false;
    $('runs').showModal();
  };

  $('closeRuns').onclick = () => $('runs').close();
  $('createRun').onsubmit = (e: SubmitEvent) => {
    e.preventDefault();
    const name = $('runName').value.trim();
    if (!validName(name)) return $('runName').focus();
    const cls = planClass();
    if (!cls) return;
    const id =
      defaultId(cls) +
      '-' +
      Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) =>
        b.toString(16).padStart(2, '0'),
      ).join('');
    const template = $('copyBuild').checked ? snapshot() : null;
    try {
      localStorage.setItem(keyFor(id) + 'name', JSON.stringify(name));
    } catch {
      return error();
    }

    choose(id);
    if (template && atlasState.profile === id) writePlan(template);
  };
}
