import { $, atlasState, planClass } from './ui.js';
import { translate } from './language.js';
import { prefix } from './storage.js';
import { selectClass } from './planner.js';
import { snapshot, writePlan } from './profiles.js';

const activeKey = (cls) => prefix + 'atlas.active.' + cls;
const keyFor = (id) => prefix + 'sid-live04.' + id + '.';
const defaultId = (cls) => 'plan-' + cls;
export const namedRun = /^plan-(Warrior|Thief|BlackSmith|Hunter)-[a-f0-9]{24}$/;
export const validName = (s) => typeof s === 'string' && s.length <= 42 && !!s.trim();
const error = () => alert(translate('Нет доступа к хранилищу браузера.'));
export function activeRun(cls) {
  try {
    const id = JSON.parse(localStorage.getItem(activeKey(cls)));
    if (namedRun.exec(id)?.[1] === cls && validName(runName(id))) return id;
  } catch {}
  return defaultId(cls);
}
function runName(id) {
  return JSON.parse(localStorage.getItem(keyFor(id) + 'name'));
}
export function showRun() {
  const id = atlasState.profile;
  const name = namedRun.test(id) ? runName(id) : translate('Забеги');
  $('runButton').querySelector('span').textContent = name;
  $('runButton').title =
    translate('Забеги') + ' · ' + (namedRun.test(id) ? name : translate('Основной'));
}
function choose(id) {
  try {
    localStorage.setItem(activeKey(planClass()), JSON.stringify(id));
  } catch {
    return error();
  }
  selectClass();
  $('runs').close();
}
function button(row, text, fn) {
  const btn = document.createElement('button');
  btn.textContent = text;
  btn.onclick = fn;
  row.append(btn);
  return btn;
}
function render() {
  const cls = planClass(),
    base = defaultId(cls);
  const list = $('runList');
  list.replaceChildren();
  const keys = Object.keys(localStorage);
  const ids = keys
    .filter((k) => k.startsWith(keyFor(base).slice(0, -1) + '-') && k.endsWith('.name'))
    .map((k) => k.slice((prefix + 'sid-live04.').length, -5))
    .filter((id) => namedRun.test(id))
    .sort();
  for (const id of [base, ...ids]) {
    const name = id === base ? translate('Основной') : runName(id);
    const row = document.createElement('div');
    row.className = 'line';
    const selected = atlasState.profile === id;
    const btn = button(row, (selected ? '✓ ' : '') + name, () => choose(id));
    btn.classList.toggle('on', selected);
    btn.dataset.run = id;
    if (id !== base) {
      button(row, translate('Переименовать'), () => {
        const value = prompt(translate('Название забега'), name)?.trim();
        if (!validName(value)) return;
        try {
          localStorage.setItem(keyFor(id) + 'name', JSON.stringify(value));
          render();
          showRun();
        } catch {
          error();
        }
      });
      button(row, translate('Удалить'), () => {
        if (!confirm(translate('Удалить забег со всеми отметками?') + '\n' + name)) return;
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
  $('createRun').onsubmit = (e) => {
    e.preventDefault();
    const name = $('runName').value.trim();
    if (!validName(name)) return $('runName').focus();
    const id =
      defaultId(planClass()) +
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
