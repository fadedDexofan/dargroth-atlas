import { $, atlasState, planClass } from './ui.js';
import { translate } from './language.js';
import { prefix } from './storage.js';
import { selectClass } from './planner.js';
import { snapshot, writePlan } from './profiles.js';

/** @param {string} cls */
const activeKey = (cls) => prefix + 'atlas.active.' + cls;
/** @param {string} id */
const keyFor = (id) => prefix + 'sid-live04.' + id + '.';
/** @param {string} cls */
const defaultId = (cls) => 'plan-' + cls;

export const namedRun = /^plan-(Warrior|Thief|BlackSmith|Hunter)-[a-f0-9]{24}$/;

/**
 * @param {unknown} s
 * @returns {s is string}
 */
export const validName = (s) => typeof s === 'string' && s.length <= 42 && !!s.trim();
const error = () => alert(translate('Browser storage unavailable.'));

/** @param {string} cls */
export function activeRun(cls) {
  try {
    /** @type {unknown} */
    const id = JSON.parse(localStorage.getItem(activeKey(cls)) ?? 'null');
    if (typeof id === 'string' && namedRun.exec(id)?.[1] === cls && validName(runName(id))) return id;
  } catch {}

  return defaultId(cls);
}

/** @param {string} id */
export function runName(id) {
  /** @type {unknown} */
  const name = JSON.parse(localStorage.getItem(keyFor(id) + 'name') ?? 'null');

  return typeof name === 'string' ? name : '';
}

export function showRun() {
  const id = atlasState.profile;
  const name = namedRun.test(id) ? runName(id) : translate('Runs');
  const label = $('runButton').querySelector('span');
  if (label) label.textContent = name;
  $('runButton').title = translate('Runs') + ' · ' + (namedRun.test(id) ? name : translate('Default'));
}

/** @param {string} id */
function choose(id) {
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

/**
 * @param {HTMLElement} row
 * @param {string} text
 * @param {() => void} fn
 */
function button(row, text, fn) {
  const btn = document.createElement('button');
  btn.textContent = text;
  btn.onclick = fn;
  row.append(btn);

  return btn;
}

function render() {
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
          render();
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
        else render();
      });
    }

    list.append(row);
  }
}

export function initRuns() {
  $('runButton').onclick = () => {
    try {
      render();
    } catch {
      return error();
    }

    $('runOffline').textContent = $('offlineStatus').textContent;
    $('createRun').reset();
    $('copyBuild').checked = false;
    $('runs').showModal();
  };

  $('closeRuns').onclick = () => $('runs').close();
  $('createRun').onsubmit = (/** @type {SubmitEvent} */ e) => {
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
